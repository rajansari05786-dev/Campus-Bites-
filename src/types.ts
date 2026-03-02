export interface User {
  id: number;
  email: string;
  name: string;
  role: 'student' | 'vendor' | 'admin';
}

export interface Shop {
  id: number;
  owner_id: number;
  name: string;
  description: string;
  category: string;
  is_open: boolean;
}

export interface MenuItem {
  id: number;
  shop_id: number;
  name: string;
  description: string;
  price: number;
  category: string;
  is_available: boolean;
}

export interface Order {
  id: number;
  user_id: number;
  shop_id: number;
  status: 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  pickup_slot: string;
  total_price: number;
  created_at: string;
  shop_name?: string;
  user_name?: string;
  items?: { id: number; name: string; quantity: number; price: number }[];
}

export interface CartItem extends MenuItem {
  quantity: number;
}
