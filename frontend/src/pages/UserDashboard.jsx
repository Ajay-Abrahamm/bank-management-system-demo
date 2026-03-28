import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { LogOut, Send, Plus, History, Wallet, CheckCircle2, Clock, XCircle } from 'lucide-react';

const seenTxKey = (userId) => `bms_seen_tx_${userId}`;
const bootKey = (userId) => `bms_boot_${userId}`;

function loadSeenSet(userId) {
  if (!userId) return new Set();
  try {
    return new Set(JSON.parse(sessionStorage.getItem(seenTxKey(userId)) || '[]'));
  } catch {
    return new Set();
  }
}

function saveSeenSet(userId, set) {
  if (!userId) return;
  sessionStorage.setItem(seenTxKey(userId), JSON.stringify([...set]));
}

/** Hide deprecated UPI Collect (manual VPA). Use Intent (mobile) or QR (desktop). @see https://razorpay.com/docs/announcements/upi-collect-migration/standard-integration/ */
const RAZORPAY_CHECKOUT_CONFIG = {
  display: {
    hide: [{ method: 'upi', flows: ['collect'] }],
    preferences: { show_default_blocks: true },
  },
};

export default function UserDashboard() {
  const [transactions, setTransactions] = useState([]);
  const [balance, setBalance] = useState(0);
  const [paymentMode, setPaymentMode] = useState('live');
  const [sendEmail, setSendEmail] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [addAmount, setAddAmount] = useState('');
  const [message, setMessage] = useState({ text: '', type: '' });
  const [userName, setUserName] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const [popupData, setPopupData] = useState({ title: '', amount: 0, subtitle: '', kind: 'added' });
  const navigate = useNavigate();

  const fetchDashboardData = useCallback(async () => {
    try {
      const [userRes, keyRes] = await Promise.all([
        api.get('/me'),
        api.get('/wallet/razorpay-key'),
      ]);
      const uid = userRes.data.id;
      setBalance(userRes.data.balance);
      setUserName(userRes.data.name);
      setUserEmail(userRes.data.email || '');
      setUserId(uid);
      setPaymentMode(keyRes.data.mode || 'live');

      const txRes = await api.get('/wallet/transactions');
      const list = txRes.data;
      setTransactions(list);

      if (uid && !sessionStorage.getItem(bootKey(uid))) {
        const seen = loadSeenSet(uid);
        list.forEach((tx) => {
          if (tx.type === 'p2p_transfer' && tx.receiver_id === uid && tx.status === 'completed') {
            seen.add(tx.id);
          }
        });
        saveSeenSet(uid, seen);
        sessionStorage.setItem(bootKey(uid), '1');
      }
    } catch (err) {
      if (err.response?.status === 401) {
        localStorage.removeItem('token');
        navigate('/login');
      }
    }
  }, [navigate]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useEffect(() => {
    const t = setInterval(() => fetchDashboardData(), 12000);
    return () => clearInterval(t);
  }, [fetchDashboardData]);

  useEffect(() => {
    if (!userId || !transactions.length) return;
    const seen = loadSeenSet(userId);
    for (const tx of transactions) {
      if (
        tx.type === 'p2p_transfer' &&
        tx.receiver_id === userId &&
        tx.status === 'completed' &&
        !seen.has(tx.id)
      ) {
        seen.add(tx.id);
        saveSeenSet(userId, seen);
        setPopupData({
          title: 'You received money',
          amount: tx.amount,
          subtitle: `From ${tx.sender_name || 'Someone'} · Paid via Razorpay (UPI / Google Pay)`,
          kind: 'received',
        });
        setShowPopup(true);
        break;
      }
    }
  }, [transactions, userId]);

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/login');
  };

  const showMessage = (text, type) => {
    setMessage({ text, type });
    setTimeout(() => setMessage({ text: '', type: '' }), 5000);
  };

  const handleSendMoney = async (e) => {
    e.preventDefault();
    if (isSending) return;
    setIsSending(true);
    const amountNum = parseFloat(sendAmount);
    try {
      const res = await api.post('/wallet/send-payment-init', {
        receiver_email: sendEmail,
        amount: amountNum,
      });
      const { order_id, amount, currency } = res.data;

      if (order_id.startsWith('mock_order_')) {
        try {
          await api.post('/wallet/verify-payment', {
            razorpay_order_id: order_id,
            razorpay_payment_id: 'mock_pay_' + Date.now(),
            razorpay_signature: 'mock_signature',
            amount: amountNum,
          });
          setPopupData({
            title: 'Payment sent (demo)',
            amount: amountNum,
            subtitle: 'Recipient is credited. Use live keys for real UPI / Google Pay.',
            kind: 'sent',
          });
          setShowPopup(true);
          setSendEmail('');
          setSendAmount('');
          await fetchDashboardData();
        } catch (err) {
          showMessage(err.response?.data?.detail || 'Verification failed', 'error');
        } finally {
          setIsSending(false);
        }
        return;
      }

      const loaded = await loadRazorpay();
      if (!loaded) throw new Error('Razorpay SDK failed to load');

      const keyRes = await api.get('/wallet/razorpay-key');
      const rzp_key = keyRes.data.key_id;
      const rzp_mode = keyRes.data.mode || 'live';

      const options = {
        key: rzp_key,
        amount: Math.round(amount * 100),
        currency,
        name: 'Bank System',
        description: `Pay to wallet: ${sendEmail}`,
        order_id,
        config: RAZORPAY_CHECKOUT_CONFIG,
        prefill: {
          email: userEmail || undefined,
        },
        handler: async function (response) {
          try {
            await api.post('/wallet/verify-payment', {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              amount: amountNum,
            });
            setPopupData({
              title: 'Payment successful',
              amount: amountNum,
              subtitle:
                'Money is credited to the recipient. They will see a confirmation if they are on the app.',
              kind: 'sent',
            });
            setShowPopup(true);
            setSendEmail('');
            setSendAmount('');
            fetchDashboardData();
          } catch (err) {
            showMessage(err.response?.data?.detail || 'Verification failed', 'error');
          } finally {
            setIsSending(false);
          }
        },
        theme: { color: '#8b5cf6' },
        modal: {
          ondismiss: function () {
            setIsSending(false);
          },
        },
      };

      if (rzp_mode === 'test') {
        showMessage('Test mode is active. Real Google Pay QR scans and real UPI IDs will be rejected. Switch to live Razorpay keys for real GPay payments.', 'error');
      }

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function () {
        setIsSending(false);
        showMessage('Payment failed or was cancelled', 'error');
      });
      rzp.open();
    } catch (err) {
      showMessage(err.response?.data?.detail || 'Failed to start payment', 'error');
      setIsSending(false);
    }
  };

  const loadRazorpay = async () => {
    if (!window.Razorpay) {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      document.body.appendChild(script);
      return new Promise((resolve) => {
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
      });
    }
    return true;
  };

  const handleAddMoney = async (e) => {
    e.preventDefault();
    if (isAdding) return;
    setIsAdding(true);
    try {
      const res = await api.post('/wallet/add-money', { amount: parseFloat(addAmount) });
      const { order_id, amount, currency } = res.data;

      if (order_id.startsWith('mock_order_')) {
        // Skip opening Razorpay script and simulate payment
        await api.post('/wallet/verify-payment', {
          razorpay_order_id: order_id,
          razorpay_payment_id: 'mock_pay_' + Date.now(),
          razorpay_signature: 'mock_signature',
          amount: parseFloat(addAmount)
        }).then(() => {
          setPopupData({
            title: 'Payment successful',
            amount: parseFloat(addAmount),
            subtitle: 'Added to your wallet (demo mode).',
            kind: 'added',
          });
          setShowPopup(true);
          setAddAmount('');
          return fetchDashboardData();
        }).catch(() => {
          showMessage('Mock Payment verification failed', 'error');
        }).finally(() => {
          setIsAdding(false);
        });
        return;
      }

      const loaded = await loadRazorpay();
      if (!loaded) throw new Error("Razorpay SDK failed to load");

      // Fetch dynamic key from backend
      const keyRes = await api.get('/wallet/razorpay-key');
      const rzp_key = keyRes.data.key_id;
      const rzp_mode = keyRes.data.mode || 'live';

      const options = {
        key: rzp_key, 
        amount: amount * 100,
        currency,
        name: 'Bank System',
        description: 'Add Funds to Wallet',
        order_id,
        config: RAZORPAY_CHECKOUT_CONFIG,
        prefill: {
          email: userEmail || undefined,
        },
        handler: async function (response) {
          try {
            await api.post('/wallet/verify-payment', {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              amount: parseFloat(addAmount)
            });
            setPopupData({
              title: 'Payment successful',
              amount: parseFloat(addAmount),
              subtitle: 'Funds added to your wallet via Razorpay.',
              kind: 'added',
            });
            setShowPopup(true);
            setAddAmount('');
            fetchDashboardData();
          } catch (err) {
            showMessage('Payment verification failed', 'error');
          } finally {
            setIsAdding(false);
          }
        },
        theme: {
          color: '#8b5cf6'
        },
        modal: {
          ondismiss: function () {
            setIsAdding(false);
          },
        },
      };

      if (rzp_mode === 'test') {
        showMessage('Test mode is active. Real Google Pay QR scans and real UPI IDs will be rejected. Switch to live Razorpay keys for real GPay payments.', 'error');
      }

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function () {
        setIsAdding(false);
        showMessage('Payment failed or was cancelled', 'error');
      });
      rzp.open();
      
    } catch (err) {
      showMessage(err.response?.data?.detail || 'Failed to initiate payment', 'error');
    }
  };

  const getStatusIcon = (status) => {
    if (status === 'completed') return <CheckCircle2 size={14} />;
    if (status === 'pending') return <Clock size={14} />;
    return <XCircle size={14} />;
  };

  return (
    <div className="container">
      {showPopup && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
          animation: 'fadeIn 0.3s'
        }}>
          <div className="card" style={{ maxWidth: '400px', width: '100%', textAlign: 'center', padding: '3rem 2rem', border: '1px solid rgba(16, 185, 129, 0.3)', boxShadow: '0 0 40px rgba(16, 185, 129, 0.2)' }}>
            <div style={{ width: '80px', height: '80px', borderRadius: '50%', background: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem', color: '#10b981' }}>
              <CheckCircle2 size={48} />
            </div>
            <h2 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>{popupData.title}</h2>
            <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
              <strong>₹{popupData.amount.toFixed(2)}</strong>
              {popupData.subtitle ? (
                <><br /><span style={{ fontSize: '0.95rem' }}>{popupData.subtitle}</span></>
              ) : popupData.kind === 'added' ? (
                <> added to your wallet.</>
              ) : null}
            </p>
            <button onClick={() => setShowPopup(false)} style={{ width: '100%', background: '#10b981' }}>OK</button>
          </div>
        </div>
      )}

      <div className="dashboard-header delay-1">
        <h2>Welcome, {userName || 'User'}</h2>
        <button onClick={handleLogout} className="secondary">
          <LogOut size={18} /> Logout
        </button>
      </div>

      <div className="balance-card delay-1">
        <h3 style={{ fontSize: '1.1rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Wallet size={24} /> Available Balance
        </h3>
        <p style={{ fontSize: '3rem', fontWeight: 700, margin: '0.5rem 0' }}>₹{balance.toFixed(2)}</p>
      </div>

      {message.text && (
        <div className="card delay-1" style={{ padding: '1rem', marginBottom: '2rem', background: message.type === 'error' ? 'rgba(244, 63, 94, 0.1)' : 'rgba(16, 185, 129, 0.1)', color: message.type === 'error' ? '#f43f5e' : '#10b981', border: `1px solid ${message.type === 'error' ? 'rgba(244, 63, 94, 0.3)' : 'rgba(16, 185, 129, 0.3)'}` }}>
          {message.text}
        </div>
      )}

      <div className="stat-grid delay-2">
        <div className="card">
          <h3 style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Send size={20} color="var(--primary-color)" /> Send Money (Razorpay)
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            <strong>Phone (Android):</strong> use a live Razorpay setup to open a UPI app such as <strong>Google Pay</strong>.{' '}
            <strong>Desktop:</strong> scan the Razorpay QR only when the account is in <strong>live</strong> mode.{' '}
            Manual UPI ID entry is disabled. If the project is using <code>rzp_test_</code> keys, real Google Pay and real UPI IDs will appear invalid.
          </p>
          {paymentMode === 'test' && (
            <div className="card" style={{ padding: '0.9rem', marginBottom: '1rem', background: 'rgba(244, 63, 94, 0.08)', border: '1px solid rgba(244, 63, 94, 0.25)', color: '#fda4af' }}>
              Razorpay is in test mode right now. Real Google Pay QR scans and real UPI IDs will fail until live keys are configured.
            </div>
          )}
          <form onSubmit={handleSendMoney}>
            <input 
              type="email" 
              placeholder="Recipient Email" 
              value={sendEmail}
              onChange={(e) => setSendEmail(e.target.value)}
              required
            />
            <input 
              type="number" 
              placeholder="Amount (INR)" 
              value={sendAmount}
              onChange={(e) => setSendAmount(e.target.value)}
              min="1"
              step="0.01"
              required
            />
            <button type="submit" style={{ width: '100%' }} disabled={isSending}>
              {isSending ? 'Opening…' : 'Pay with Razorpay'}
            </button>
          </form>
        </div>

        <div className="card">
          <h3 style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Plus size={20} color="var(--secondary-color)" /> Add Funds
          </h3>
          <form onSubmit={handleAddMoney}>
            <input 
              type="number" 
              placeholder="Amount to Add" 
              value={addAmount}
              onChange={(e) => setAddAmount(e.target.value)}
              min="1"
              required
            />
            <button type="submit" className="secondary" style={{ width: '100%' }} disabled={isAdding}>
              {isAdding ? 'Processing...' : 'Proceed to Pay'}
            </button>
          </form>
        </div>
      </div>

      <div className="card delay-3">
        <h3 style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <History size={20} color="var(--text-muted)" /> Transaction History
        </h3>
        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map(tx => (
                <tr key={tx.id}>
                  <td>{new Date(tx.timestamp).toLocaleString()}</td>
                  <td style={{ textTransform: 'capitalize' }}>{tx.type.replace('_', ' ')}</td>
                  <td style={{ fontWeight: 600, color: (tx.type === 'transfer' || tx.type === 'p2p_transfer') && tx.sender_id === userId ? 'var(--danger-color)' : 'var(--text-main)' }}>
                    ₹{tx.amount.toFixed(2)}
                  </td>
                  <td>
                    <span className={`badge badge-${tx.status === 'completed' ? 'success' : tx.status === 'pending' ? 'pending' : 'danger'}`}>
                      {getStatusIcon(tx.status)} {tx.status}
                    </span>
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '3rem 0' }}>
                    <History size={48} style={{ opacity: 0.2, margin: '0 auto 1rem' }} />
                    <p>No transactions found.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
