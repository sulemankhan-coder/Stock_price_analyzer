"""
Phase 5: MongoDB persistence layer (Stock_price_analyzer) - PyMongo.

Why a database here?
    * `analyses`      - every /api/analyze run is logged (prediction, signal, risk,
                        sentiment summary) so the dashboard can show a history and
                        later score predictions against the real next-day close.
    * `news_articles` - FinBERT-scored Finnhub headlines are archived (deduplicated)
                        so news sentiment can be reviewed over time and reused as a
                        future model feature, without spending Finnhub quota again.

MongoDB is OPTIONAL at runtime: if the server is unreachable the API keeps working
and simply reports `database: "unavailable"` (writes are skipped, reads return []).
Works with a local MongoDB server or a MongoDB Atlas `mongodb+srv://` URI.
"""

from __future__ import annotations

from datetime import datetime, timezone
import logging
import threading
import time
from typing import Any

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import PyMongoError

from backend import config

logger = logging.getLogger(__name__)

RECONNECT_COOLDOWN_SECONDS = 30


class Database:
    def __init__(self, uri: str, db_name: str, timeout_ms: int) -> None:
        self._uri = uri
        self._db_name = db_name
        self._timeout_ms = timeout_ms
        self._client: MongoClient | None = None
        self._db = None
        self._last_failure = 0.0
        self._lock = threading.Lock()
        self.last_error: str | None = None
        # Thread-safe in-memory fallback for paper trading when MongoDB is offline
        self._mem_portfolio: dict[str, Any] | None = None
        self._mem_trades: list[dict[str, Any]] = []

    # -- connection management --------------------------------------------------
    def connect(self) -> bool:
        """Connect, ping and ensure indexes. Returns True when MongoDB is usable."""
        with self._lock:
            if self._db is not None:
                return True
            if time.time() - self._last_failure < RECONNECT_COOLDOWN_SECONDS and self._last_failure:
                return False
            try:
                client = MongoClient(
                    self._uri,
                    serverSelectionTimeoutMS=self._timeout_ms,
                    connectTimeoutMS=self._timeout_ms,
                    tz_aware=True,
                    appname="stock_price_analyzer",
                )
                client.admin.command("ping")
                db = client[self._db_name]
                self._ensure_indexes(db)
                self._client, self._db = client, db
                self.last_error = None
                logger.info("Connected to MongoDB database '%s'.", self._db_name)
                return True
            except PyMongoError as exc:
                self._last_failure = time.time()
                self.last_error = str(exc).split(",")[0][:200]
                logger.warning("MongoDB unavailable: %s", self.last_error)
                return False

    @staticmethod
    def _ensure_indexes(db) -> None:
        db.analyses.create_index([("ticker", ASCENDING), ("created_at", DESCENDING)])
        db.news_articles.create_index(
            [("ticker", ASCENDING), ("headline_key", ASCENDING)], unique=True
        )
        db.news_articles.create_index([("ticker", ASCENDING), ("published_at", DESCENDING)])
        db.paper_trades.create_index([("portfolio_id", ASCENDING), ("executed_at", DESCENDING)])

    def close(self) -> None:
        with self._lock:
            if self._client is not None:
                self._client.close()
            self._client, self._db = None, None

    @property
    def db(self):
        if self._db is None:
            self.connect()
        return self._db

    def status(self) -> str:
        db = self.db
        if db is None:
            return "unavailable"
        try:
            db.client.admin.command("ping")
            return "connected"
        except PyMongoError as exc:
            self.last_error = str(exc)[:200]
            return "unavailable"

    def use_client(self, client: MongoClient) -> None:
        """Inject an existing client (used by tests with mongomock)."""
        with self._lock:
            self._client = client
            self._db = client[self._db_name]
            self._ensure_indexes(self._db)

    # -- analyses ----------------------------------------------------------------
    def save_analysis(self, record: dict[str, Any]) -> str | None:
        db = self.db
        if db is None:
            return None
        try:
            doc = dict(record)
            doc.setdefault("created_at", datetime.now(timezone.utc))
            return str(db.analyses.insert_one(doc).inserted_id)
        except PyMongoError as exc:
            logger.warning("Failed to save analysis: %s", exc)
            return None

    def get_analyses(self, ticker: str, limit: int = 20) -> list[dict[str, Any]]:
        db = self.db
        if db is None:
            return []
        try:
            cursor = (
                db.analyses.find({"ticker": ticker})
                .sort("created_at", DESCENDING)
                .limit(int(limit))
            )
            return list(cursor)
        except PyMongoError as exc:
            logger.warning("Failed to read analyses: %s", exc)
            return []

    def set_actual_outcome(self, doc_id: Any, outcome: dict[str, Any]) -> None:
        db = self.db
        if db is None:
            return
        try:
            db.analyses.update_one({"_id": doc_id}, {"$set": {"outcome": outcome}})
        except PyMongoError as exc:
            logger.warning("Failed to store outcome: %s", exc)

    # -- news archive -------------------------------------------------------------
    def upsert_articles(self, ticker: str, articles: list[dict[str, Any]]) -> int:
        db = self.db
        if db is None or not articles:
            return 0
        now = datetime.now(timezone.utc)
        inserted = 0
        try:
            for art in articles:
                key = (art.get("url") or art.get("headline") or "").strip().lower()
                if not key:
                    continue
                result = db.news_articles.update_one(
                    {"ticker": ticker, "headline_key": key},
                    {
                        "$set": {
                            "headline": art.get("headline"),
                            "source": art.get("source"),
                            "url": art.get("url"),
                            "published_at": art.get("published_at"),
                            "label": art.get("label"),
                            "confidence": art.get("confidence"),
                            "score": art.get("score"),
                            "last_seen_at": now,
                        },
                        "$setOnInsert": {"first_seen_at": now},
                    },
                    upsert=True,
                )
                inserted += int(result.upserted_id is not None)
            return inserted
        except PyMongoError as exc:
            logger.warning("Failed to archive articles: %s", exc)
            return inserted

    def get_articles(self, ticker: str, limit: int = 50) -> list[dict[str, Any]]:
        db = self.db
        if db is None:
            return []
        try:
            cursor = (
                db.news_articles.find({"ticker": ticker}, {"headline_key": 0})
                .sort("published_at", DESCENDING)
                .limit(int(limit))
            )
            return list(cursor)
        except PyMongoError as exc:
            logger.warning("Failed to read articles: %s", exc)
            return []

    # -- paper trading portfolio --------------------------------------------------
    @staticmethod
    def _default_portfolio_doc(initial_cash: float = 10000.0) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        return {
            "_id": "default",
            "initial_cash": float(initial_cash),
            "cash_balance": float(initial_cash),
            "realized_pnl": 0.0,
            "positions": {},
            "created_at": now,
            "updated_at": now,
        }

    def get_or_create_portfolio(
        self, initial_cash: float = 10000.0
    ) -> tuple[dict[str, Any], str]:
        """Return `(portfolio_doc, storage)` where storage is 'mongodb' or 'memory'."""
        db = self.db
        if db is not None:
            try:
                doc = db.paper_portfolio.find_one({"_id": "default"})
                if doc is None:
                    doc = self._default_portfolio_doc(initial_cash)
                    db.paper_portfolio.insert_one(doc)
                return doc, "mongodb"
            except PyMongoError as exc:
                logger.warning("Failed to load paper portfolio from MongoDB: %s", exc)

        with self._lock:
            if self._mem_portfolio is None:
                self._mem_portfolio = self._default_portfolio_doc(initial_cash)
            return dict(self._mem_portfolio), "memory"

    def save_portfolio(self, doc: dict[str, Any]) -> str:
        """Persist updated paper portfolio state; returns 'mongodb' or 'memory'."""
        updated = dict(doc)
        updated["_id"] = "default"
        updated["updated_at"] = datetime.now(timezone.utc)
        db = self.db
        if db is not None:
            try:
                db.paper_portfolio.replace_one({"_id": "default"}, updated, upsert=True)
                return "mongodb"
            except PyMongoError as exc:
                logger.warning("Failed to save paper portfolio to MongoDB: %s", exc)

        with self._lock:
            self._mem_portfolio = updated
        return "memory"

    def record_paper_trade(self, trade: dict[str, Any]) -> tuple[dict[str, Any], str]:
        """Insert a paper trade ledger entry; returns `(saved_doc, storage)`."""
        entry = dict(trade)
        entry.setdefault("portfolio_id", "default")
        entry.setdefault("executed_at", datetime.now(timezone.utc))
        db = self.db
        if db is not None:
            try:
                res = db.paper_trades.insert_one(entry)
                entry["_id"] = res.inserted_id
                return entry, "mongodb"
            except PyMongoError as exc:
                logger.warning("Failed to record paper trade in MongoDB: %s", exc)

        with self._lock:
            entry["_id"] = f"mem-{len(self._mem_trades) + 1}"
            self._mem_trades.insert(0, entry)
        return entry, "memory"

    def get_paper_trades(self, limit: int = 50) -> list[dict[str, Any]]:
        db = self.db
        if db is not None:
            try:
                cursor = (
                    db.paper_trades.find({"portfolio_id": "default"})
                    .sort("executed_at", DESCENDING)
                    .limit(int(limit))
                )
                return list(cursor)
            except PyMongoError as exc:
                logger.warning("Failed to load paper trades from MongoDB: %s", exc)

        with self._lock:
            return list(self._mem_trades[: int(limit)])

    def reset_portfolio(self, initial_cash: float = 10000.0) -> tuple[dict[str, Any], str]:
        """Reset wallet to `initial_cash`, clear all positions and trade history."""
        fresh = self._default_portfolio_doc(initial_cash)
        db = self.db
        if db is not None:
            try:
                db.paper_portfolio.replace_one({"_id": "default"}, fresh, upsert=True)
                db.paper_trades.delete_many({"portfolio_id": "default"})
                with self._lock:
                    self._mem_portfolio = None
                    self._mem_trades = []
                return fresh, "mongodb"
            except PyMongoError as exc:
                logger.warning("Failed to reset paper portfolio in MongoDB: %s", exc)

        with self._lock:
            self._mem_portfolio = fresh
            self._mem_trades = []
        return dict(fresh), "memory"


database = Database(config.MONGODB_URI, config.MONGODB_DB_NAME, config.MONGODB_TIMEOUT_MS)


def serialize_doc(doc: dict[str, Any]) -> dict[str, Any]:
    """Make a Mongo document JSON-friendly (ObjectId -> str, datetime -> ISO-8601)."""
    out: dict[str, Any] = {}
    for key, value in doc.items():
        if key == "_id":
            out["id"] = str(value)
        elif isinstance(value, datetime):
            aware = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
            out[key] = aware.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        elif isinstance(value, dict):
            out[key] = serialize_doc(value)
        elif isinstance(value, list):
            out[key] = [serialize_doc(item) if isinstance(item, dict) else item for item in value]
        else:
            out[key] = value
    return out
