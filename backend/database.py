from motor.motor_asyncio import AsyncIOMotorClient
from typing import Optional
from backend.config import settings

class Database:
    client: Optional[AsyncIOMotorClient] = None

db = Database()

def get_db():
    return db.client[settings.DATABASE_NAME]

async def connect_to_mongo():
    db.client = AsyncIOMotorClient(settings.MONGODB_URL)
    print("Connected to MongoDB")

async def close_mongo_connection():
    if db.client:
        db.client.close()
        print("MongoDB connection closed")
