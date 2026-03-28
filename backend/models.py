from pydantic import BaseModel, EmailStr, Field
from typing import Optional, List
from datetime import datetime

class UserBase(BaseModel):
    name: str
    email: EmailStr

class UserCreate(UserBase):
    password: str

class UserInDB(UserBase):
    id: str = Field(alias="_id")
    role: str = "user"
    balance: float = 0.0

class UserResponse(UserBase):
    id: str
    role: str
    balance: float

class Token(BaseModel):
    access_token: str
    token_type: str

class TokenData(BaseModel):
    email: Optional[str] = None
    role: Optional[str] = None
    user_id: Optional[str] = None

class TransactionBase(BaseModel):
    amount: float

class SendMoneyRequest(TransactionBase):
    receiver_email: str

class AddMoneyRequest(TransactionBase):
    pass

class TransactionInDB(BaseModel):
    id: str = Field(alias="_id")
    sender_id: Optional[str] = None
    receiver_id: Optional[str] = None
    amount: float
    type: str  # "transfer", "add_funds", "reversal"
    status: str # "completed", "pending", "failed"
    timestamp: datetime
    razorpay_order_id: Optional[str] = None
    razorpay_payment_id: Optional[str] = None

class TransactionResponse(BaseModel):
    id: str
    sender_id: Optional[str] = None
    receiver_id: Optional[str] = None
    sender_name: Optional[str] = None
    receiver_name: Optional[str] = None
    amount: float
    type: str
    status: str
    timestamp: datetime

class PaymentVerification(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    amount: float

