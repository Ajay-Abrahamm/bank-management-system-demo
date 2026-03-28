from fastapi import APIRouter, Depends, HTTPException, status
from backend.security import get_current_admin
from backend.database import get_db
from bson import ObjectId

router = APIRouter()

@router.get("/analytics")
async def get_analytics(current_admin: dict = Depends(get_current_admin)):
    db = get_db()
    
    total_users = await db.users.count_documents({})
    total_transactions = await db.transactions.count_documents({})
    
    # Calculate total volume (sum of all completed transfers)
    pipeline = [
        {"$match": {"status": "completed", "type": {"$in": ["transfer", "p2p_transfer"]}}},
        {"$group": {"_id": None, "totalAmount": {"$sum": "$amount"}}}
    ]
    volume_result = await db.transactions.aggregate(pipeline).to_list(length=1)
    total_volume = volume_result[0]["totalAmount"] if volume_result else 0
    
    # Total funds added
    pipeline_added = [
        {"$match": {"status": "completed", "type": "add_funds"}},
        {"$group": {"_id": None, "totalAdded": {"$sum": "$amount"}}}
    ]
    added_result = await db.transactions.aggregate(pipeline_added).to_list(length=1)
    total_added = added_result[0]["totalAdded"] if added_result else 0
    
    return {
        "total_users": total_users,
        "total_transactions": total_transactions,
        "total_volume_transferred": total_volume,
        "total_funds_added": total_added
    }

@router.post("/reverse/{transaction_id}")
async def reverse_transaction(transaction_id: str, current_admin: dict = Depends(get_current_admin)):
    db = get_db()
    
    try:
        tx = await db.transactions.find_one({"_id": ObjectId(transaction_id)})
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid transaction ID")
        
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
        
    if tx["type"] not in {"transfer", "p2p_transfer"} or tx["status"] != "completed":
        raise HTTPException(status_code=400, detail="Can only reverse completed user-to-user transfers")
        
    # Reverse the balances
    await db.users.update_one(
        {"_id": ObjectId(tx["sender_id"])},
        {"$inc": {"balance": tx["amount"]}}
    )
    await db.users.update_one(
        {"_id": ObjectId(tx["receiver_id"])},
        {"$inc": {"balance": -tx["amount"]}}
    )
    
    # Create a reversal transaction record
    reversal_tx = {
        "sender_id": tx["receiver_id"],
        "receiver_id": tx["sender_id"],
        "sender_name": tx.get("receiver_name"),
        "receiver_name": tx.get("sender_name"),
        "amount": tx["amount"],
        "type": "reversal",
        "status": "completed",
        "timestamp": tx["timestamp"] # Will replace soon
    }
    
    import datetime
    reversal_tx["timestamp"] = datetime.datetime.now(datetime.timezone.utc)
    
    await db.transactions.insert_one(reversal_tx)
    
    # Mark original transaction as reversed (status update)
    await db.transactions.update_one(
        {"_id": ObjectId(transaction_id)},
        {"$set": {"status": "reversed"}}
    )
    
    return {"status": "Transaction successfully reversed"}

@router.get("/users")
async def get_all_users(current_admin: dict = Depends(get_current_admin)):
    db = get_db()
    
    cursor = db.users.find({})
    users = await cursor.to_list(length=1000)
    for u in users:
        u["id"] = str(u["_id"])
        del u["_id"]
        del u["password"]
        
    return users
