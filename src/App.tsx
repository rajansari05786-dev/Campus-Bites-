import React, { useState, useEffect } from 'react';
import { 
  Utensils, 
  Clock, 
  ShoppingBag, 
  ChevronRight, 
  Plus, 
  Minus, 
  X,
  CheckCircle2,
  AlertCircle,
  TrendingUp,
  Store,
  User as UserIcon,
  LogOut,
  Sparkles,
  Heart,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  MessageSquare,
  Send,
  Bot
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Shop, MenuItem, Order, CartItem, User } from './types';
import { predictDemand, getPersonalizedChatResponse } from './services/geminiService';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import ReactMarkdown from 'react-markdown';

// Mock current user for demo
const MOCK_STUDENT: User = { id: 1, email: 'student@university.edu', name: 'Alex Student', role: 'student' };
const MOCK_VENDOR: User = { id: 2, email: 'vendor@cafe.com', name: 'Chef Mario', role: 'vendor' };

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<'landing' | 'student' | 'vendor'>('landing');
  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShop, setSelectedShop] = useState<Shop | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [allMenuItems, setAllMenuItems] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [pickupSlot, setPickupSlot] = useState('12:00 - 12:15');
  const [searchQuery, setSearchQuery] = useState('');
  const [aiInsights, setAiInsights] = useState<any>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [ws, setWs] = useState<WebSocket | null>(null);
  const [vendorTab, setVendorTab] = useState<'orders' | 'menu'>('orders');
  const [expandedOrders, setExpandedOrders] = useState<number[]>([]);
  const [isMenuModalOpen, setIsMenuModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [menuForm, setMenuForm] = useState({ name: '', description: '', price: '', category: 'Main', is_available: true });
  const [salesData, setSalesData] = useState<{ date: string, total: number }[]>([]);
  const [favorites, setFavorites] = useState<number[]>(() => {
    const saved = localStorage.getItem('campusbites_favorites');
    return saved ? JSON.parse(saved) : [];
  });
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'model', text: string }[]>([
    { role: 'model', text: "Hey there! I'm CampusBites AI. 🍔 Hungry? I can suggest something based on what you usually like!" }
  ]);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatEndRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, isChatOpen]);

  useEffect(() => {
    localStorage.setItem('campusbites_favorites', JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    if (user) {
      const socket = new WebSocket(`${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}?userId=${user.id}`);
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === 'order_update') {
          fetchOrders();
        }
      };
      setWs(socket);
      return () => socket.close();
    }
  }, [user]);

  useEffect(() => {
    fetchShops();
    fetchAllMenuItems();
  }, []);

  const fetchShops = async () => {
    const res = await fetch('/api/shops');
    const data = await res.json();
    setShops(data);
  };

  const fetchAllMenuItems = async () => {
    const res = await fetch('/api/menu');
    const data = await res.json();
    setAllMenuItems(data);
  };

  const fetchMenu = async (shopId: number) => {
    const res = await fetch(`/api/shops/${shopId}/menu`);
    const data = await res.json();
    setMenu(data);
  };

  const fetchOrders = async () => {
    if (!user) return;
    const endpoint = user.role === 'student' ? `/api/orders/user/${user.id}` : `/api/orders/shop/1`; // Hardcoded shopId for demo
    const res = await fetch(endpoint);
    const data = await res.json();
    setOrders(data);
    if (user.role === 'vendor') fetchSalesAnalytics();
  };

  const fetchSalesAnalytics = async () => {
    const res = await fetch('/api/analytics/sales/1');
    const data = await res.json();
    // Sort by date ascending for the chart
    const sortedData = data.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
    setSalesData(sortedData);
  };

  const handleLogin = (role: 'student' | 'vendor') => {
    const selectedUser = role === 'student' ? MOCK_STUDENT : MOCK_VENDOR;
    setUser(selectedUser);
    setView(role);
    if (role === 'vendor') fetchOrders();
  };

  const addToCart = (item: MenuItem) => {
    // If cart has items, ensure new item is from the same shop
    if (cart.length > 0 && cart[0].shop_id !== item.shop_id) {
      alert("You can only order from one shop at a time. Please clear your cart first.");
      return;
    }

    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  };

  const removeFromCart = (itemId: number) => {
    setCart(prev => prev.filter(i => i.id !== itemId));
  };

  const updateQuantity = (itemId: number, delta: number) => {
    setCart(prev => prev.map(i => {
      if (i.id === itemId) {
        const newQty = Math.max(1, i.quantity + delta);
        return { ...i, quantity: newQty };
      }
      return i;
    }));
  };

  const placeOrder = async () => {
    if (!user || cart.length === 0) return;
    
    // Use selectedShop if available, otherwise derive from first cart item
    const shopId = selectedShop?.id || cart[0].shop_id;
    if (!shopId) return;

    const totalPrice = cart.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: user.id,
        shopId,
        items: cart,
        pickupSlot,
        totalPrice
      })
    });
    if (res.ok) {
      setCart([]);
      setSelectedShop(null);
      fetchOrders();
    }
  };

  const updateOrderStatus = async (orderId: number, status: string) => {
    await fetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    fetchOrders();
  };

  const handleSendMessage = async () => {
    if (!chatInput.trim() || isChatLoading) return;

    const userMessage = chatInput.trim();
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', text: userMessage }]);
    setIsChatLoading(true);

    const history = chatMessages.map(m => ({
      role: m.role,
      parts: [{ text: m.text }]
    }));

    const response = await getPersonalizedChatResponse(
      userMessage,
      orders.filter(o => o.status === 'completed'),
      allMenuItems,
      history
    );

    setChatMessages(prev => [...prev, { role: 'model', text: response || "I'm not sure what to say. 😅" }]);
    setIsChatLoading(false);
  };

  const getAiInsights = async () => {
    setIsAiLoading(true);
    const insights = await predictDemand(orders);
    setAiInsights(insights);
    setIsAiLoading(false);
  };

  const handleSaveMenuItem = async () => {
    const payload = {
      ...menuForm,
      price: parseFloat(menuForm.price),
      shopId: 1 // Hardcoded for demo
    };

    const url = editingItem ? `/api/menu/${editingItem.id}` : '/api/menu';
    const method = editingItem ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      setIsMenuModalOpen(false);
      setEditingItem(null);
      setMenuForm({ name: '', description: '', price: '', category: 'Main', is_available: true });
      fetchMenu(1); // Refresh menu
      fetchAllMenuItems();
    }
  };

  const handleDeleteMenuItem = async (id: number) => {
    if (!confirm('Are you sure you want to delete this item?')) return;
    const res = await fetch(`/api/menu/${id}`, { method: 'DELETE' });
    if (res.ok) fetchMenu(1);
  };

  const toggleAvailability = async (item: MenuItem) => {
    const res = await fetch(`/api/menu/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...item,
        is_available: !item.is_available
      })
    });
    if (res.ok) {
      fetchMenu(1);
      fetchAllMenuItems();
    }
  };

  const toggleFavorite = (itemId: number) => {
    setFavorites(prev => 
      prev.includes(itemId) 
        ? prev.filter(id => id !== itemId) 
        : [...prev, itemId]
    );
  };

  const toggleOrderExpansion = (orderId: number) => {
    setExpandedOrders(prev => 
      prev.includes(orderId) 
        ? prev.filter(id => id !== orderId) 
        : [...prev, orderId]
    );
  };

  const filteredMenu = menu.filter(item => 
    item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    item.category.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getStatusProgress = (status: string) => {
    switch (status) {
      case 'pending': return 20;
      case 'preparing': return 60;
      case 'ready': return 100;
      case 'completed': return 100;
      default: return 0;
    }
  };

  const StatusTimeline = ({ status }: { status: string }) => {
    const steps = [
      { id: 'pending', label: 'Ordered', icon: Clock },
      { id: 'preparing', label: 'Preparing', icon: Utensils },
      { id: 'ready', label: 'Ready', icon: CheckCircle2 },
    ];

    const currentIdx = steps.findIndex(s => s.id === status);

    return (
      <div className="flex items-center justify-between w-full mt-6 mb-2 relative">
        <div className="absolute top-1/2 left-0 w-full h-0.5 bg-zinc-100 -translate-y-1/2 z-0" />
        <motion.div 
          initial={{ width: 0 }}
          animate={{ width: `${(currentIdx / (steps.length - 1)) * 100}%` }}
          transition={{ type: 'spring', stiffness: 50, damping: 20 }}
          className="absolute top-1/2 left-0 h-0.5 bg-brand-500 -translate-y-1/2 z-0"
        />
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const isCompleted = idx <= currentIdx;
          const isCurrent = idx === currentIdx;

          return (
            <div key={step.id} className="relative z-10 flex flex-col items-center">
              {/* Ping effect for current step */}
              {isCurrent && (
                <motion.div 
                  initial={{ scale: 0.8, opacity: 0.5 }}
                  animate={{ scale: 2, opacity: 0 }}
                  transition={{ repeat: Infinity, duration: 2, ease: "easeOut" }}
                  className="absolute top-0 w-8 h-8 rounded-full bg-brand-400/30"
                />
              )}
              
              <motion.div 
                key={`${step.id}-${isCurrent}`}
                initial={isCurrent ? { scale: 0.8 } : false}
                animate={isCurrent ? { 
                  scale: [1, 1.15, 1],
                  boxShadow: [
                    "0 0 0px rgba(34, 197, 94, 0)",
                    "0 0 15px rgba(34, 197, 94, 0.3)",
                    "0 0 0px rgba(34, 197, 94, 0)"
                  ]
                } : { scale: 1 }}
                transition={isCurrent ? { 
                  scale: { repeat: Infinity, duration: 3, ease: "easeInOut" },
                  boxShadow: { repeat: Infinity, duration: 3, ease: "easeInOut" }
                } : { duration: 0.5 }}
                className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-colors duration-500 ${
                  isCompleted ? 'bg-white border-brand-500 text-brand-500' : 'bg-white border-zinc-200 text-zinc-300'
                }`}
              >
                <Icon size={14} />
              </motion.div>
              
              <motion.span 
                animate={{ 
                  color: isCompleted ? '#15803d' : '#a1a1aa',
                  opacity: isCompleted ? 1 : 0.5,
                  y: isCurrent ? -2 : 0
                }}
                className="text-[10px] font-bold mt-2 uppercase tracking-tighter"
              >
                {step.label}
              </motion.span>
            </div>
          );
        })}
      </div>
    );
  };

  const renderLanding = () => (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-gradient-to-br from-brand-50 to-white">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center max-w-2xl"
      >
        <div className="inline-flex items-center justify-center w-20 h-20 bg-brand-500 text-white rounded-3xl mb-8 shadow-lg shadow-brand-500/20">
          <Utensils size={40} />
        </div>
        <h1 className="text-5xl font-bold tracking-tight text-zinc-900 mb-4">
          CampusBites
        </h1>
        <p className="text-xl text-zinc-600 mb-12">
          Smart food ordering for the modern campus. Skip the queue, pre-order your meals, and enjoy structured pickup slots.
        </p>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full">
          <button 
            onClick={() => handleLogin('student')}
            className="flex flex-col items-center p-8 bg-white rounded-2xl border border-zinc-200 hover:border-brand-500 hover:bg-brand-50 transition-all group"
          >
            <UserIcon className="mb-4 text-zinc-400 group-hover:text-brand-500" size={32} />
            <span className="text-lg font-semibold">I'm a Student</span>
            <span className="text-sm text-zinc-500">Order food & skip queues</span>
          </button>
          <button 
            onClick={() => handleLogin('vendor')}
            className="flex flex-col items-center p-8 bg-white rounded-2xl border border-zinc-200 hover:border-brand-500 hover:bg-brand-50 transition-all group"
          >
            <Store className="mb-4 text-zinc-400 group-hover:text-brand-500" size={32} />
            <span className="text-lg font-semibold">I'm a Vendor</span>
            <span className="text-sm text-zinc-500">Manage orders & analytics</span>
          </button>
        </div>
      </motion.div>
    </div>
  );

  const renderStudentView = () => (
    <div className="max-w-6xl mx-auto p-6">
      <header className="flex justify-between items-center mb-12">
        <div>
          <h2 className="text-3xl font-bold">Welcome, {user?.name}</h2>
          <p className="text-zinc-500">What's on the menu today?</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1 bg-brand-50 rounded-full border border-brand-100">
            <div className="w-2 h-2 bg-brand-500 rounded-full animate-pulse" />
            <span className="text-[10px] font-bold text-brand-700 uppercase tracking-wider">Live</span>
          </div>
          <button onClick={() => setView('landing')} className="p-2 text-zinc-400 hover:text-zinc-900"><LogOut size={20} /></button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {/* Favorites Section */}
          {!selectedShop && favorites.length > 0 && (
            <section>
              <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                <Heart size={20} className="text-red-500 fill-red-500" />
                Your Favorites
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allMenuItems.filter(item => favorites.includes(item.id)).map(item => (
                  <motion.div 
                    key={item.id}
                    whileHover={{ scale: 1.02 }}
                    className={`p-4 bg-white rounded-2xl border border-zinc-200 shadow-sm flex items-center justify-between ${!item.is_available ? 'opacity-60 grayscale-[0.5]' : ''}`}
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <h5 className="font-bold">{item.name}</h5>
                        {!item.is_available && (
                          <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-[10px] font-bold uppercase rounded">Out of Stock</span>
                        )}
                        <span className="px-1.5 py-0.5 bg-zinc-100 text-zinc-500 text-[10px] font-bold uppercase rounded">
                          {(item as any).shop_name}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 mb-2 line-clamp-1">{item.description}</p>
                      <span className="text-brand-600 font-bold text-sm">${item.price.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button 
                        onClick={() => toggleFavorite(item.id)}
                        className="p-2 text-red-500 bg-red-50 rounded-lg transition-all"
                      >
                        <Heart size={18} fill="currentColor" />
                      </button>
                      <button 
                        onClick={() => item.is_available && addToCart(item)}
                        disabled={!item.is_available}
                        className={`p-2 rounded-lg transition-colors ${
                          item.is_available 
                            ? 'bg-brand-50 text-brand-600 hover:bg-brand-500 hover:text-white' 
                            : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                        }`}
                      >
                        <Plus size={18} />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          )}

          {/* Shops List */}
          {!selectedShop ? (
            <section>
              <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                <Store size={20} className="text-brand-500" />
                Available Outlets
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {shops.map(shop => (
                  <motion.div 
                    key={shop.id}
                    whileHover={{ scale: 1.02 }}
                    onClick={() => { setSelectedShop(shop); fetchMenu(shop.id); }}
                    className="p-6 bg-white rounded-2xl border border-zinc-200 cursor-pointer card-hover"
                  >
                    <div className="flex justify-between items-start mb-2">
                      <h4 className="font-bold text-lg">{shop.name}</h4>
                      <span className="px-2 py-1 bg-brand-100 text-brand-700 text-xs font-medium rounded-full">{shop.category}</span>
                    </div>
                    <p className="text-sm text-zinc-500 mb-4">{shop.description}</p>
                    <div className="flex items-center text-xs text-zinc-400 gap-4">
                      <span className="flex items-center gap-1"><Clock size={14} /> 10-15 mins</span>
                      <span className="flex items-center gap-1"><CheckCircle2 size={14} className="text-green-500" /> Open</span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          ) : (
            <section>
              <button 
                onClick={() => setSelectedShop(null)}
                className="mb-6 text-sm text-zinc-500 flex items-center gap-1 hover:text-zinc-900"
              >
                <ChevronRight size={16} className="rotate-180" /> Back to outlets
              </button>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                <h3 className="text-2xl font-bold">{selectedShop.name} Menu</h3>
                <div className="relative flex-1 max-w-xs">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <ShoppingBag size={16} className="text-zinc-400" />
                  </div>
                  <input
                    type="text"
                    placeholder="Search menu..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="block w-full pl-10 pr-3 py-2 border border-zinc-200 rounded-xl leading-5 bg-white placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 sm:text-sm transition-all"
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery('')}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-zinc-400 hover:text-zinc-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4">
                {filteredMenu.map(item => (
                  <div key={item.id} className={`flex items-center justify-between p-4 bg-white rounded-xl border border-zinc-100 ${!item.is_available ? 'opacity-60' : ''}`}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <h5 className="font-semibold">{item.name}</h5>
                        {!item.is_available && (
                          <span className="px-1.5 py-0.5 bg-red-100 text-red-600 text-[10px] font-bold uppercase rounded">Out of Stock</span>
                        )}
                        <span className="px-1.5 py-0.5 bg-zinc-100 text-zinc-500 text-[10px] font-bold uppercase rounded">{item.category}</span>
                      </div>
                      <p className="text-sm text-zinc-500">{item.description}</p>
                      <span className="text-brand-600 font-bold">${item.price.toFixed(2)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button 
                        onClick={() => toggleFavorite(item.id)}
                        className={`p-2 rounded-lg transition-all ${
                          favorites.includes(item.id) 
                            ? 'text-red-500 bg-red-50' 
                            : 'text-zinc-300 hover:text-red-400 hover:bg-zinc-50'
                        }`}
                      >
                        <Heart size={20} fill={favorites.includes(item.id) ? "currentColor" : "none"} />
                      </button>
                      <button 
                        onClick={() => item.is_available && addToCart(item)}
                        disabled={!item.is_available}
                        className={`p-2 rounded-lg transition-colors ${
                          item.is_available 
                            ? 'bg-brand-50 text-brand-600 hover:bg-brand-500 hover:text-white' 
                            : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                        }`}
                      >
                        <Plus size={20} />
                      </button>
                    </div>
                  </div>
                ))}
                {filteredMenu.length === 0 && (
                  <div className="text-center py-12 bg-zinc-50 rounded-2xl border border-dashed border-zinc-200">
                    <p className="text-zinc-400">No items match your search.</p>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Active Orders */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <Clock size={20} className="text-brand-500" />
                Active Orders
              </h3>
              <div className="flex items-center gap-2 px-3 py-1 bg-brand-50 rounded-full border border-brand-100">
                <div className="w-1.5 h-1.5 bg-brand-500 rounded-full animate-pulse" />
                <span className="text-[9px] font-bold text-brand-700 uppercase tracking-widest">Live Updates</span>
              </div>
            </div>
            <div className="space-y-4">
              {orders.filter(o => ['pending', 'preparing', 'ready'].includes(o.status)).map(order => (
                <motion.div 
                  layout
                  key={order.id} 
                  className="p-6 bg-white rounded-2xl border border-zinc-200 shadow-sm overflow-hidden"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex-1 cursor-pointer" onClick={() => toggleOrderExpansion(order.id)}>
                      <div className="flex items-center gap-2">
                        <div className="font-bold text-lg">{order.shop_name}</div>
                        <span className="text-zinc-300 font-mono text-xs">#{order.id}</span>
                        {expandedOrders.includes(order.id) ? <ChevronUp size={16} className="text-zinc-400" /> : <ChevronDown size={16} className="text-zinc-400" />}
                      </div>
                      <div className="text-xs text-zinc-500 flex items-center gap-2">
                        <Clock size={12} /> Pickup: <span className="font-bold text-brand-600">{order.pickup_slot}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {order.status === 'pending' && (
                        <button 
                          onClick={() => updateOrderStatus(order.id, 'cancelled')}
                          className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                          title="Cancel Order"
                        >
                          <X size={18} />
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <StatusTimeline status={order.status} />
                  
                  <AnimatePresence>
                    {expandedOrders.includes(order.id) && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="mt-4 overflow-hidden"
                      >
                        <div className="bg-zinc-50 rounded-xl p-4 space-y-2">
                          <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Items</div>
                          {order.items?.map((item, idx) => (
                            <div key={idx} className="flex justify-between text-sm">
                              <span className="text-zinc-600">{item.quantity}x {item.name}</span>
                              <span className="font-bold">${(item.price * item.quantity).toFixed(2)}</span>
                            </div>
                          ))}
                          <div className="border-t border-zinc-200 pt-2 mt-2 flex justify-between font-bold text-sm">
                            <span>Total</span>
                            <span>${order.total_price.toFixed(2)}</span>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))}
              {orders.filter(o => ['pending', 'preparing', 'ready'].includes(o.status)).length === 0 && (
                <div className="text-center py-12 bg-zinc-50 rounded-2xl border border-dashed border-zinc-200">
                  <p className="text-zinc-400">No active orders. Hungry?</p>
                </div>
              )}
            </div>
          </section>

          {/* Past Order History */}
          <section>
            <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <ShoppingBag size={20} className="text-zinc-500" />
              Order History
            </h3>
            <div className="space-y-3">
              {orders.filter(o => ['completed', 'cancelled'].includes(o.status)).map(order => (
                <div key={order.id} className="p-4 bg-white/50 rounded-xl border border-zinc-100 flex items-center justify-between opacity-80">
                  <div>
                    <div className="font-medium text-zinc-700">{order.shop_name}</div>
                    <div className="text-xs text-zinc-400">{new Date(order.created_at).toLocaleDateString()} • ${order.total_price.toFixed(2)}</div>
                  </div>
                  <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                    order.status === 'completed' ? 'bg-zinc-100 text-zinc-600' : 'bg-red-50 text-red-400'
                  }`}>
                    {order.status}
                  </div>
                </div>
              ))}
              {orders.filter(o => ['completed', 'cancelled'].includes(o.status)).length === 0 && (
                <p className="text-zinc-400 text-sm italic py-4 border border-dashed border-zinc-200 rounded-xl text-center">No past orders.</p>
              )}
            </div>
          </section>
        </div>

        {/* Cart Sidebar */}
        <div className="lg:col-span-1">
          <div className="sticky top-6 space-y-6">
            <div className="p-6 bg-white rounded-2xl border border-zinc-200 shadow-sm">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <ShoppingBag size={20} />
                  Your Cart
                  {cart.length > 0 && (
                    <span className="text-[10px] font-bold text-brand-500 uppercase bg-brand-50 px-2 py-0.5 rounded ml-2">
                      {shops.find(s => s.id === cart[0].shop_id)?.name}
                    </span>
                  )}
                </h3>
                {cart.length > 0 && (
                  <button 
                    onClick={() => setCart([])}
                    className="text-xs font-medium text-red-500 hover:text-red-600 transition-colors"
                  >
                    Clear All
                  </button>
                )}
              </div>
              {cart.length > 0 ? (
                <>
                  <div className="space-y-4 mb-8 max-h-64 overflow-y-auto pr-2">
                    {cart.map(item => (
                      <div key={item.id} className="flex items-center justify-between group">
                        <div className="flex-1">
                          <div className="text-sm font-medium group-hover:text-brand-600 transition-colors">{item.name}</div>
                          <div className="text-xs text-zinc-500">${item.price.toFixed(2)}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-1 bg-zinc-50 p-1 rounded-full border border-zinc-100">
                            <button 
                              onClick={() => updateQuantity(item.id, -1)} 
                              className="w-6 h-6 flex items-center justify-center bg-white text-zinc-600 hover:bg-zinc-100 rounded-full shadow-sm transition-all"
                            >
                              <Minus size={12} />
                            </button>
                            <span className="text-xs font-bold w-6 text-center">{item.quantity}</span>
                            <button 
                              onClick={() => updateQuantity(item.id, 1)} 
                              className="w-6 h-6 flex items-center justify-center bg-white text-zinc-600 hover:bg-zinc-100 rounded-full shadow-sm transition-all"
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                          <button 
                            onClick={() => removeFromCart(item.id)} 
                            className="w-8 h-8 flex items-center justify-center text-zinc-400 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                            title="Remove item"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  
                  <div className="mb-6">
                    <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 block">Pickup Slot</label>
                    <select 
                      value={pickupSlot}
                      onChange={(e) => setPickupSlot(e.target.value)}
                      className="w-full p-2 bg-zinc-50 border border-zinc-200 rounded-lg text-sm"
                    >
                      <option>12:00 - 12:15</option>
                      <option>12:15 - 12:30</option>
                      <option>12:30 - 12:45</option>
                      <option>13:00 - 13:15</option>
                    </select>
                  </div>

                  <div className="border-t border-zinc-100 pt-4 mb-6">
                    <div className="flex justify-between font-bold text-lg">
                      <span>Total</span>
                      <span>${cart.reduce((sum, i) => sum + i.price * i.quantity, 0).toFixed(2)}</span>
                    </div>
                  </div>
                  
                  <button 
                    onClick={placeOrder}
                    className="w-full py-3 bg-brand-500 text-white rounded-xl font-bold hover:bg-brand-600 transition-colors shadow-lg shadow-brand-500/20"
                  >
                    Confirm Order
                  </button>
                </>
              ) : (
                <div className="text-center py-8">
                  <ShoppingBag size={48} className="mx-auto text-zinc-100 mb-4" />
                  <p className="text-zinc-400 text-sm">Your cart is empty</p>
                </div>
              )}
            </div>

            {/* AI Suggestion Box */}
            <div className="p-6 bg-zinc-900 text-white rounded-2xl shadow-xl overflow-hidden relative">
              <div className="absolute top-0 right-0 p-4 opacity-10">
                <Sparkles size={80} />
              </div>
              <h4 className="text-sm font-bold uppercase tracking-widest text-brand-500 mb-2 flex items-center gap-2">
                <Sparkles size={16} />
                Smart Suggestion
              </h4>
              <p className="text-sm text-zinc-300 leading-relaxed">
                Based on your preference for healthy options, the <strong>Veggie Wrap</strong> at Central Cafeteria is a top pick today!
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Floating AI Chat */}
      <div className="fixed bottom-6 right-6 z-50">
        <AnimatePresence>
          {isChatOpen && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.95 }}
              className="absolute bottom-16 right-0 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-zinc-200 flex flex-col overflow-hidden"
              style={{ height: '500px' }}
            >
              {/* Chat Header */}
              <div className="p-4 bg-zinc-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-brand-500 flex items-center justify-center">
                    <Bot size={18} className="text-white" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold">CampusBites AI</h4>
                    <div className="flex items-center gap-1">
                      <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" />
                      <span className="text-[10px] text-zinc-400 uppercase font-bold tracking-widest">Online</span>
                    </div>
                  </div>
                </div>
                <button 
                  onClick={() => setIsChatOpen(false)}
                  className="p-1 hover:bg-white/10 rounded-lg transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Chat Messages */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-zinc-50/50">
                {chatMessages.map((msg, idx) => (
                  <div 
                    key={idx} 
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div className={`max-w-[80%] p-3 rounded-2xl text-sm ${
                      msg.role === 'user' 
                        ? 'bg-brand-500 text-white rounded-tr-none' 
                        : 'bg-white border border-zinc-200 text-zinc-800 rounded-tl-none shadow-sm'
                    }`}>
                      <div className="markdown-body">
                        <ReactMarkdown>{msg.text}</ReactMarkdown>
                      </div>
                    </div>
                  </div>
                ))}
                {isChatLoading && (
                  <div className="flex justify-start">
                    <div className="bg-white border border-zinc-200 p-3 rounded-2xl rounded-tl-none shadow-sm flex gap-1">
                      <div className="w-1.5 h-1.5 bg-zinc-300 rounded-full animate-bounce" />
                      <div className="w-1.5 h-1.5 bg-zinc-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                      <div className="w-1.5 h-1.5 bg-zinc-300 rounded-full animate-bounce [animation-delay:0.4s]" />
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Chat Input */}
              <div className="p-4 bg-white border-t border-zinc-100">
                <div className="relative">
                  <input 
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                    placeholder="Ask for recommendations..."
                    className="w-full pl-4 pr-12 py-3 bg-zinc-50 border border-zinc-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-all"
                  />
                  <button 
                    onClick={handleSendMessage}
                    disabled={!chatInput.trim() || isChatLoading}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-brand-500 text-white rounded-lg hover:bg-brand-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    <Send size={16} />
                  </button>
                </div>
                <p className="text-[10px] text-zinc-400 text-center mt-2">Powered by Gemini AI</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={() => setIsChatOpen(!isChatOpen)}
          className={`w-14 h-14 rounded-full shadow-2xl flex items-center justify-center transition-all ${
            isChatOpen ? 'bg-zinc-900 text-white' : 'bg-brand-500 text-white'
          }`}
        >
          {isChatOpen ? <X size={24} /> : <MessageSquare size={24} />}
          {!isChatOpen && (
            <div className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 border-2 border-white rounded-full" />
          )}
        </motion.button>
      </div>
    </div>
  );

  const renderVendorView = () => (
    <div className="max-w-6xl mx-auto p-6">
      <header className="flex justify-between items-center mb-12">
        <div>
          <h2 className="text-3xl font-bold">Vendor Dashboard</h2>
          <p className="text-zinc-500">Central Cafeteria • {new Date().toLocaleDateString()}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex bg-zinc-100 p-1 rounded-xl">
            <button 
              onClick={() => setVendorTab('orders')}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${vendorTab === 'orders' ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500 hover:text-zinc-700'}`}
            >
              Orders
            </button>
            <button 
              onClick={() => { setVendorTab('menu'); fetchMenu(1); }}
              className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${vendorTab === 'menu' ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500 hover:text-zinc-700'}`}
            >
              Menu
            </button>
          </div>
          <button onClick={() => setView('landing')} className="p-2 text-zinc-400 hover:text-zinc-900"><LogOut size={20} /></button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {vendorTab === 'orders' ? (
            <>
              <section>
                <h3 className="text-xl font-semibold mb-6 flex items-center gap-2">
                  <Clock size={20} className="text-brand-500" />
                  Incoming Orders
                </h3>
                <div className="grid grid-cols-1 gap-4">
                  {orders.filter(o => o.status !== 'completed' && o.status !== 'cancelled').map(order => (
                    <motion.div 
                      layout
                      key={order.id}
                      className="p-6 bg-white rounded-2xl border border-zinc-200 shadow-sm"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
                        <div className="flex-1 cursor-pointer" onClick={() => toggleOrderExpansion(order.id)}>
                          <div className="flex items-center gap-3 mb-1">
                            <span className="font-bold text-lg">#{order.id}</span>
                            <span className="text-zinc-400 text-sm">• {order.user_name}</span>
                            {expandedOrders.includes(order.id) ? <ChevronUp size={16} className="text-zinc-400" /> : <ChevronDown size={16} className="text-zinc-400" />}
                          </div>
                          <div className="text-sm text-zinc-500">Slot: <span className="text-brand-600 font-medium">{order.pickup_slot}</span></div>
                        </div>
                        
                        <div className="flex gap-2">
                          {order.status === 'pending' && (
                            <button 
                              onClick={() => updateOrderStatus(order.id, 'preparing')}
                              className="px-4 py-2 bg-blue-500 text-white rounded-lg text-sm font-bold hover:bg-blue-600 transition-colors"
                            >
                              Start Preparing
                            </button>
                          )}
                          {order.status === 'preparing' && (
                            <button 
                              onClick={() => updateOrderStatus(order.id, 'ready')}
                              className="px-4 py-2 bg-green-500 text-white rounded-lg text-sm font-bold hover:bg-green-600 transition-colors"
                            >
                              Mark Ready
                            </button>
                          )}
                          {order.status === 'ready' && (
                            <button 
                              onClick={() => updateOrderStatus(order.id, 'completed')}
                              className="px-4 py-2 bg-zinc-900 text-white rounded-lg text-sm font-bold hover:bg-black transition-colors"
                            >
                              Handed Over
                            </button>
                          )}
                        </div>
                      </div>

                      <AnimatePresence>
                        {expandedOrders.includes(order.id) && (
                          <motion.div 
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="bg-zinc-50 rounded-xl p-4 space-y-2 mb-4">
                              <div className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-2">Order Items</div>
                              {order.items?.map((item, idx) => (
                                <div key={idx} className="flex justify-between text-sm">
                                  <span className="text-zinc-700 font-medium">{item.quantity}x {item.name}</span>
                                  <span className="text-zinc-400">${(item.price * item.quantity).toFixed(2)}</span>
                                </div>
                              ))}
                              <div className="border-t border-zinc-200 pt-2 mt-2 flex justify-between font-bold text-sm">
                                <span>Total</span>
                                <span>${order.total_price.toFixed(2)}</span>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <div className="flex gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          order.status === 'pending' ? 'bg-amber-100 text-amber-700' : 
                          order.status === 'preparing' ? 'bg-blue-100 text-blue-700' :
                          'bg-green-100 text-green-700'
                        }`}>
                          {order.status}
                        </span>
                      </div>
                    </motion.div>
                  ))}
                  {orders.filter(o => o.status !== 'completed' && o.status !== 'cancelled').length === 0 && (
                    <div className="text-center py-12 bg-zinc-50 rounded-2xl border border-dashed border-zinc-200">
                      <p className="text-zinc-400">No active orders at the moment.</p>
                    </div>
                  )}
                </div>
              </section>

              {/* AI Demand Prediction Section */}
              <section>
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-semibold flex items-center gap-2">
                    <Sparkles size={20} className="text-brand-500" />
                    AI Demand Predictions
                  </h3>
                  <button 
                    onClick={getAiInsights}
                    disabled={isAiLoading}
                    className="flex items-center gap-2 px-4 py-2 bg-zinc-900 text-white rounded-xl text-sm font-bold hover:bg-black transition-all shadow-lg shadow-zinc-900/20 disabled:opacity-50"
                  >
                    {isAiLoading ? 'Analyzing...' : 'Generate Predictions'}
                  </button>
                </div>

                {isAiLoading ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="h-48 bg-zinc-100 rounded-2xl animate-pulse"></div>
                    <div className="h-48 bg-zinc-100 rounded-2xl animate-pulse"></div>
                  </div>
                ) : aiInsights ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="p-6 bg-white rounded-2xl border border-zinc-200 shadow-sm">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="p-2 bg-brand-50 text-brand-600 rounded-lg">
                          <Clock size={20} />
                        </div>
                        <div>
                          <h4 className="font-bold text-zinc-900">Peak Hours</h4>
                          <p className="text-xs text-zinc-500">Predicted for today</p>
                        </div>
                      </div>
                      <div className="text-2xl font-bold text-brand-600 mb-2">{aiInsights.peak_hours}</div>
                      <p className="text-sm text-zinc-600 italic">"{aiInsights.peak_reason}"</p>
                    </div>

                    <div className="p-6 bg-white rounded-2xl border border-zinc-200 shadow-sm">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="p-2 bg-amber-50 text-amber-600 rounded-lg">
                          <TrendingUp size={20} />
                        </div>
                        <div>
                          <h4 className="font-bold text-zinc-900">Inventory Focus</h4>
                          <p className="text-xs text-zinc-500">Stock up recommendations</p>
                        </div>
                      </div>
                      <p className="text-sm text-zinc-700 leading-relaxed">{aiInsights.inventory_focus}</p>
                    </div>

                    <div className="md:col-span-2 p-6 bg-zinc-900 text-white rounded-2xl shadow-xl relative overflow-hidden">
                      <div className="absolute top-0 right-0 p-8 opacity-10">
                        <Sparkles size={120} />
                      </div>
                      <h4 className="text-sm font-bold uppercase tracking-widest text-brand-500 mb-4 flex items-center gap-2">
                        <Sparkles size={16} />
                        Menu Optimizations
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {aiInsights.menu_optimizations?.map((opt: any, idx: number) => (
                          <div key={idx} className="p-4 bg-white/5 rounded-xl border border-white/10">
                            <div className="font-bold text-brand-400 mb-1">{opt.item}</div>
                            <p className="text-xs text-zinc-400">{opt.suggestion}</p>
                          </div>
                        ))}
                      </div>
                      <div className="mt-6 pt-6 border-t border-white/10">
                        <p className="text-sm italic text-zinc-300">
                          <strong>Pro Tip:</strong> {aiInsights.smart_tip}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12 bg-zinc-50 rounded-2xl border border-dashed border-zinc-200">
                    <p className="text-zinc-400">No predictions generated yet. Click the button to analyze your order history.</p>
                  </div>
                )}
              </section>
            </>
          ) : (
            <section>
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xl font-semibold flex items-center gap-2">
                  <Utensils size={20} className="text-brand-500" />
                  Menu Management
                </h3>
                <button 
                  onClick={() => { setEditingItem(null); setMenuForm({ name: '', description: '', price: '', category: 'Main', is_available: true }); setIsMenuModalOpen(true); }}
                  className="flex items-center gap-2 px-4 py-2 bg-brand-500 text-white rounded-xl text-sm font-bold hover:bg-brand-600 transition-all shadow-lg shadow-brand-500/20"
                >
                  <Plus size={18} /> Add Item
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4">
                {menu.map(item => (
                  <div key={item.id} className={`p-4 bg-white rounded-xl border border-zinc-200 flex items-center justify-between ${!item.is_available ? 'bg-zinc-50' : ''}`}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`font-bold ${!item.is_available ? 'text-zinc-400 line-through' : ''}`}>{item.name}</span>
                        <span className="px-1.5 py-0.5 bg-zinc-100 text-zinc-500 text-[10px] font-bold uppercase rounded">{item.category}</span>
                        {!item.is_available && <span className="text-[10px] font-bold text-red-500 uppercase tracking-wider">Out of Stock</span>}
                      </div>
                      <p className="text-xs text-zinc-500">{item.description}</p>
                      <div className="text-sm font-bold text-brand-600 mt-1">${item.price.toFixed(2)}</div>
                    </div>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => toggleAvailability(item)}
                        title={item.is_available ? "Mark as Out of Stock" : "Mark as Available"}
                        className={`p-2 rounded-lg transition-all ${item.is_available ? 'text-zinc-400 hover:text-brand-600 hover:bg-brand-50' : 'text-brand-600 bg-brand-50'}`}
                      >
                        {item.is_available ? <Eye size={18} /> : <EyeOff size={18} />}
                      </button>
                      <button 
                        onClick={() => { setEditingItem(item); setMenuForm({ name: item.name, description: item.description, price: item.price.toString(), category: item.category, is_available: !!item.is_available }); setIsMenuModalOpen(true); }}
                        className="p-2 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-all"
                      >
                        <TrendingUp size={18} className="rotate-90" />
                      </button>
                      <button 
                        onClick={() => handleDeleteMenuItem(item.id)}
                        className="p-2 text-zinc-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Sales Analytics (Always visible or only on orders tab?) */}
          {vendorTab === 'orders' && (
            <section>
              <h3 className="text-xl font-semibold mb-6 flex items-center gap-2">
                <TrendingUp size={20} className="text-brand-500" />
                Sales Performance (Last 7 Days)
              </h3>
              <div className="p-6 bg-white rounded-2xl border border-zinc-200 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={salesData.length > 0 ? salesData : [
                    { date: 'Mon', total: 400 },
                    { date: 'Tue', total: 300 },
                    { date: 'Wed', total: 600 },
                    { date: 'Thu', total: 800 },
                    { date: 'Fri', total: 500 },
                    { date: 'Sat', total: 200 },
                    { date: 'Sun', total: 150 },
                  ]}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                    <XAxis 
                      dataKey="date" 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fontSize: 10, fill: '#a1a1aa' }} 
                      tickFormatter={(str) => {
                        try {
                          return new Date(str).toLocaleDateString(undefined, { weekday: 'short' });
                        } catch {
                          return str;
                        }
                      }}
                    />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#a1a1aa' }} />
                    <Tooltip 
                      contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                      formatter={(value: number) => [`$${value.toFixed(2)}`, 'Sales']}
                      labelFormatter={(label) => new Date(label).toLocaleDateString()}
                    />
                    <Line type="monotone" dataKey="total" stroke="#22c55e" strokeWidth={3} dot={{ r: 4, fill: '#22c55e' }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </div>

        {/* AI Insights Sidebar */}
        <div className="lg:col-span-1">
          <div className="sticky top-6 space-y-6">
            <div className="p-6 bg-brand-50 rounded-2xl border border-brand-100">
              <h4 className="text-sm font-bold text-brand-800 mb-2 flex items-center gap-2">
                <AlertCircle size={16} />
                Inventory Alert
              </h4>
              <p className="text-sm text-brand-700">
                <strong>Classic Burger</strong> is trending! You might run out of patties by 1:30 PM based on current order velocity.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Menu Item Modal */}
      <AnimatePresence>
        {isMenuModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-8 w-full max-w-md shadow-2xl"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-2xl font-bold">{editingItem ? 'Edit Item' : 'Add New Item'}</h3>
                <button onClick={() => setIsMenuModalOpen(false)} className="p-2 text-zinc-400 hover:text-zinc-900"><X size={24} /></button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">Item Name</label>
                  <input 
                    type="text" 
                    value={menuForm.name}
                    onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
                    placeholder="e.g. Spicy Chicken Burger"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">Description</label>
                  <textarea 
                    value={menuForm.description}
                    onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
                    className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none h-24 resize-none"
                    placeholder="Describe the item..."
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">Price ($)</label>
                    <input 
                      type="number" 
                      step="0.01"
                      value={menuForm.price}
                      onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                      className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
                      placeholder="5.99"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">Category</label>
                    <select 
                      value={menuForm.category}
                      onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                      className="w-full p-3 bg-zinc-50 border border-zinc-200 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none"
                    >
                      <option>Main</option>
                      <option>Side</option>
                      <option>Beverage</option>
                      <option>Dessert</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 bg-zinc-50 rounded-xl border border-zinc-200">
                  <input 
                    type="checkbox" 
                    id="is_available"
                    checked={menuForm.is_available}
                    onChange={(e) => setMenuForm({ ...menuForm, is_available: e.target.checked })}
                    className="w-5 h-5 accent-brand-500 rounded border-zinc-300"
                  />
                  <label htmlFor="is_available" className="text-sm font-medium text-zinc-700 cursor-pointer">Available for Order</label>
                </div>
                <button 
                  onClick={handleSaveMenuItem}
                  className="w-full py-4 bg-brand-500 text-white rounded-2xl font-bold hover:bg-brand-600 transition-all shadow-lg shadow-brand-500/20 mt-4"
                >
                  {editingItem ? 'Save Changes' : 'Add to Menu'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-50">
      <AnimatePresence mode="wait">
        {view === 'landing' && renderLanding()}
        {view === 'student' && renderStudentView()}
        {view === 'vendor' && renderVendorView()}
      </AnimatePresence>
    </div>
  );
}
