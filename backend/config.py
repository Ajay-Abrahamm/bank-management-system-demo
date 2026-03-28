from pydantic_settings import BaseSettings
import os

class Settings(BaseSettings):
    PROJECT_NAME: str = "Bank Management System"
    MONGODB_URL: str = os.getenv("MONGODB_URL", "mongodb://localhost:27017")
    DATABASE_NAME: str = "bms_db"
    
    SECRET_KEY: str = "this_should_be_a_secure_random_string_in_production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 # 1 day

    RAZORPAY_KEY_ID: str = os.getenv("RAZORPAY_KEY_ID", "test_rzp_key_id")
    RAZORPAY_KEY_SECRET: str = os.getenv("RAZORPAY_KEY_SECRET", "test_rzp_key_secret")

    class Config:
        env_file = ".env"

settings = Settings()
