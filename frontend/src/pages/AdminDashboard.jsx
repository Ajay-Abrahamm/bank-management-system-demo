import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { LogOut, Activity, Users, DollarSign, RefreshCw, Layers } from 'lucide-react';

export default function AdminDashboard() {
  const [users, setUsers] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [revTxId, setRevTxId] = useState('');
  const navigate = useNavigate();

  const fetchAdminData = async () => {
    try {
      const statsReq = await api.get('/admin/analytics');
      setAnalytics(statsReq.data);

      const usersReq = await api.get('/admin/users');
      setUsers(usersReq.data);

    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        localStorage.removeItem('token');
        navigate('/login');
      }
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/login');
  };

  const showMessage = (text, type) => {
    setMessage({ text, type });
    setTimeout(() => setMessage({ text: '', type: '' }), 5000);
  };

  const handleReverse = async (e) => {
    e.preventDefault();
    try {
      await api.post(`/admin/reverse/${revTxId}`);
      showMessage('Transaction reversed successfully', 'success');
      setRevTxId('');
      fetchAdminData();
    } catch (err) {
      showMessage(err.response?.data?.detail || 'Failed to reverse transaction', 'error');
    }
  };

  return (
    <div className="container" style={{ maxWidth: '1400px' }}>
      <div className="dashboard-header delay-1">
        <h2><Activity size={28} style={{ verticalAlign: 'middle', marginRight: '0.75rem', color: 'var(--primary-color)' }}/> Admin Portal</h2>
        <button onClick={handleLogout} className="secondary">
          <LogOut size={18} /> Logout
        </button>
      </div>

      {message.text && (
        <div className="card delay-1" style={{ padding: '1rem', marginBottom: '2rem', background: message.type === 'error' ? 'rgba(244, 63, 94, 0.1)' : 'rgba(16, 185, 129, 0.1)', color: message.type === 'error' ? '#f43f5e' : '#10b981', border: `1px solid ${message.type === 'error' ? 'rgba(244, 63, 94, 0.3)' : 'rgba(16, 185, 129, 0.3)'}` }}>
          {message.text}
        </div>
      )}

      {analytics && (
        <div className="stat-grid delay-2" style={{ marginBottom: '2rem' }}>
          <div className="balance-card" style={{ padding: '2rem' }}>
            <h3 style={{ fontSize: '1rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Layers size={20} /> Total Volume (Transfers)
            </h3>
            <p style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0.5rem 0' }}>₹{analytics.total_volume_transferred.toFixed(2)}</p>
          </div>
          <div className="balance-card" style={{ padding: '2rem', background: 'linear-gradient(135deg, #10b981, #059669)', boxShadow: '0 0 20px rgba(16, 185, 129, 0.4)' }}>
            <h3 style={{ fontSize: '1rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Users size={20} /> Total Users
            </h3>
            <p style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0.5rem 0' }}>{analytics.total_users}</p>
          </div>
          <div className="balance-card" style={{ padding: '2rem', background: 'linear-gradient(135deg, #f59e0b, #d97706)', boxShadow: '0 0 20px rgba(245, 158, 11, 0.4)' }}>
            <h3 style={{ fontSize: '1rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <DollarSign size={20} /> Funds Added
            </h3>
            <p style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0.5rem 0' }}>₹{analytics.total_funds_added.toFixed(2)}</p>
          </div>
          <div className="balance-card" style={{ padding: '2rem', background: 'linear-gradient(135deg, #3b82f6, #2563eb)', boxShadow: '0 0 20px rgba(59, 130, 246, 0.4)' }}>
            <h3 style={{ fontSize: '1rem', opacity: 0.9, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Activity size={20} /> Total Transactions
            </h3>
            <p style={{ fontSize: '2.5rem', fontWeight: 700, margin: '0.5rem 0' }}>{analytics.total_transactions}</p>
          </div>
        </div>
      )}

      <div className="card delay-3" style={{ marginBottom: '2rem' }}>
        <h3 style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <RefreshCw size={20} color="var(--danger-color)" /> Reverse Transaction
        </h3>
        <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', fontSize: '0.9rem' }}>
          Enter a transaction ID to reverse a completed user-to-user transfer.
        </p>
        <form onSubmit={handleReverse} style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <input 
            type="text" 
            placeholder="Transaction ID (e.g. 507f1f77bcf86cd799439011)" 
            value={revTxId}
            onChange={(e) => setRevTxId(e.target.value)}
            required
            style={{ marginBottom: 0, flex: 1, minWidth: '300px' }}
          />
          <button type="submit" className="danger" style={{ whiteSpace: 'nowrap', padding: '1rem 2rem' }}>Reverse Transfer</button>
        </form>
      </div>

      <div className="card delay-3">
        <h3 style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Users size={20} color="var(--primary-color)" /> Registered Users
        </h3>
        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>System ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Balance</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: '0.85rem', color: 'var(--text-muted)' }}>{u.id}</td>
                  <td style={{ fontWeight: 500 }}>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={`badge badge-${u.role === 'admin' ? 'danger' : 'success'}`}>
                      {u.role === 'admin' ? 'Administrator' : 'User'}
                    </span>
                  </td>
                  <td style={{ fontWeight: 600 }}>₹{u.balance.toFixed(2)}</td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '2rem 0', color: 'var(--text-muted)' }}>No users found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
