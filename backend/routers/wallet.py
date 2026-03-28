from fastapi import APIRouter, Depends, HTTPException, status
from backend.models import SendMoneyRequest, AddMoneyRequest, TransactionResponse, PaymentVerification
from backend.security import get_current_user
from backend.database import get_db
from backend.config import settings
import razorpay
from datetime import datetime, timezone
from bson import ObjectId

router = APIRouter()

# Initialize Razorpay client
razorpay_client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))


def _razorpay_mode() -> str:
    key_id = (settings.RAZORPAY_KEY_ID or "").strip().lower()
    return "test" if key_id.startswith("rzp_test_") or key_id == "test_rzp_key_id" else "live"

@router.get("/razorpay-key")
async def get_razorpay_key():
    return {"key_id": settings.RAZORPAY_KEY_ID, "mode": _razorpay_mode()}

@router.post("/add-money")
async def add_money(request: AddMoneyRequest, current_user: dict = Depends(get_current_user)):
    db = get_db()
    
    amount_in_paise = int(request.amount * 100)
    
    try:
        if _razorpay_mode() == "test":
            order = {"id": f"mock_order_{current_user['_id']}_{int(datetime.now().timestamp())}"}
        else:
            order = razorpay_client.order.create({
                "amount": amount_in_paise,
                "currency": "INR",
                "receipt": f"receipt_{current_user['_id']}",
                "payment_capture": 1
            })
        # Save pending transaction
        transaction = {
            "sender_id": None,
            "receiver_id": str(current_user["_id"]),
            "amount": request.amount,
            "type": "add_funds",
            "status": "pending",
            "timestamp": datetime.now(timezone.utc),
            "razorpay_order_id": order["id"]
        }
        await db.transactions.insert_one(transaction)
        
        return {"order_id": order["id"], "amount": request.amount, "currency": "INR"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/send-payment-init")
async def send_payment_init(request: SendMoneyRequest, current_user: dict = Depends(get_current_user)):
    """Create a Razorpay order so the sender can pay via UPI (e.g. Google Pay) and credit the recipient after verification."""
    db = get_db()

    if current_user["email"] == request.receiver_email:
        raise HTTPException(status_code=400, detail="Cannot send money to yourself")

    receiver = await db.users.find_one({"email": request.receiver_email})
    if not receiver:
        raise HTTPException(status_code=404, detail="Receiver not found")

    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be positive")

    amount_in_paise = int(round(request.amount * 100))

    try:
        if _razorpay_mode() == "test":
            order = {"id": f"mock_order_send_{current_user['_id']}_{int(datetime.now().timestamp())}"}
        else:
            order = razorpay_client.order.create({
                "amount": amount_in_paise,
                "currency": "INR",
                "receipt": f"p2p_{current_user['_id']}_{int(datetime.now().timestamp())}",
                "payment_capture": 1,
                "notes": {
                    "purpose": "p2p_transfer",
                    "sender_email": current_user["email"],
                    "receiver_email": request.receiver_email,
                },
            })

        transaction = {
            "sender_id": str(current_user["_id"]),
            "receiver_id": str(receiver["_id"]),
            "sender_name": current_user["name"],
            "receiver_name": receiver["name"],
            "amount": request.amount,
            "type": "p2p_transfer",
            "status": "pending",
            "timestamp": datetime.now(timezone.utc),
            "razorpay_order_id": order["id"],
        }
        await db.transactions.insert_one(transaction)

        return {"order_id": order["id"], "amount": request.amount, "currency": "INR"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

def _tx_amount(transaction: dict) -> float:
    return float(transaction["amount"])

@router.post("/verify-payment")
async def verify_payment(verification: PaymentVerification, current_user: dict = Depends(get_current_user)):
    db = get_db()
    uid = str(current_user["_id"])
    
    try:
        if _razorpay_mode() == "test" and verification.razorpay_order_id.startswith("mock_order_"):
            pass  # Mock verification successful
        else:
            razorpay_client.utility.verify_payment_signature({
                'razorpay_order_id': verification.razorpay_order_id,
                'razorpay_payment_id': verification.razorpay_payment_id,
                'razorpay_signature': verification.razorpay_signature
            })
        
        transaction = await db.transactions.find_one({"razorpay_order_id": verification.razorpay_order_id})
        
        if not transaction or transaction["status"] != "pending":
            raise HTTPException(status_code=400, detail="Invalid order or already processed")

        amount = _tx_amount(transaction)
        if abs(amount - verification.amount) > 0.01:
            raise HTTPException(status_code=400, detail="Amount mismatch")

        tx_type = transaction.get("type")

        if tx_type == "add_funds":
            if transaction.get("receiver_id") != uid:
                raise HTTPException(status_code=403, detail="Not authorized for this order")
        elif tx_type == "p2p_transfer":
            if transaction.get("sender_id") != uid:
                raise HTTPException(status_code=403, detail="Only the payer can complete this payment")
        else:
            raise HTTPException(status_code=400, detail="Unknown transaction type")

        await db.transactions.update_one(
            {"_id": transaction["_id"]},
            {"$set": {"status": "completed", "razorpay_payment_id": verification.razorpay_payment_id}}
        )

        if tx_type == "add_funds":
            await db.users.update_one(
                {"_id": ObjectId(uid)},
                {"$inc": {"balance": amount}}
            )
            return {"status": "Payment verified and wallet credited", "type": "add_funds"}

        await db.users.update_one(
            {"_id": ObjectId(transaction["receiver_id"])},
            {"$inc": {"balance": amount}}
        )
        return {
            "status": "Payment verified; recipient wallet credited",
            "type": "p2p_transfer",
            "receiver_id": transaction["receiver_id"],
        }

    except razorpay.errors.SignatureVerificationError:
        await db.transactions.update_one(
            {"razorpay_order_id": verification.razorpay_order_id},
            {"$set": {"status": "failed"}}
        )
        raise HTTPException(status_code=400, detail="Signature verification failed")

@router.post("/send")
async def send_money(request: SendMoneyRequest, current_user: dict = Depends(get_current_user)):
    db = get_db()
    
    if current_user["email"] == request.receiver_email:
        raise HTTPException(status_code=400, detail="Cannot send money to yourself")
        
    receiver = await db.users.find_one({"email": request.receiver_email})
    if not receiver:
        raise HTTPException(status_code=404, detail="Receiver not found")
        
    if current_user["balance"] < request.amount:
        raise HTTPException(status_code=400, detail="Insufficient balance")
        
    # Transaction document
    transaction = {
        "sender_id": str(current_user["_id"]),
        "receiver_id": str(receiver["_id"]),
        "amount": request.amount,
        "type": "transfer",
        "status": "completed",
        "timestamp": datetime.now(timezone.utc)
    }
    
    # Ideally should use MongoDB transactions for real atomicity
    await db.users.update_one(
        {"_id": ObjectId(current_user["_id"])},
        {"$inc": {"balance": -request.amount}}
    )
    await db.users.update_one(
        {"_id": ObjectId(receiver["_id"])},
        {"$inc": {"balance": request.amount}}
    )
    result = await db.transactions.insert_one(transaction)
    
    # return the saved transaction
    created_tx = await db.transactions.find_one({"_id": result.inserted_id})
    if created_tx:
        created_tx["id"] = str(created_tx["_id"])
        del created_tx["_id"]
    return created_tx

@router.get("/transactions", response_model=list[TransactionResponse])
async def get_transactions(current_user: dict = Depends(get_current_user)):
    db = get_db()
    
    user_id = str(current_user["_id"])
    
    # Get all transactions where the user is sender or receiver
    cursor = db.transactions.find({
        "$or": [
            {"sender_id": user_id},
            {"receiver_id": user_id}
        ]
    }).sort("timestamp", -1)
    
    transactions = await cursor.to_list(length=100)
    for tx in transactions:
        tx["id"] = str(tx["_id"])
        
    return transactions
