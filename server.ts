import express from "express";
import { createServer as createViteServer } from "vite";
import { createServer as createHttpServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("campusbites.db");

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE,
    name TEXT,
    role TEXT DEFAULT 'student' -- 'student', 'vendor', 'admin'
  );

  CREATE TABLE IF NOT EXISTS shops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER,
    name TEXT,
    description TEXT,
    category TEXT,
    is_open BOOLEAN DEFAULT 1,
    FOREIGN KEY(owner_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS menu_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shop_id INTEGER,
    name TEXT,
    description TEXT,
    price REAL,
    category TEXT,
    is_available BOOLEAN DEFAULT 1,
    FOREIGN KEY(shop_id) REFERENCES shops(id)
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    shop_id INTEGER,
    status TEXT DEFAULT 'pending', -- 'pending', 'preparing', 'ready', 'completed', 'cancelled'
    pickup_slot TEXT,
    total_price REAL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(shop_id) REFERENCES shops(id)
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER,
    menu_item_id INTEGER,
    quantity INTEGER,
    price REAL,
    FOREIGN KEY(order_id) REFERENCES orders(id),
    FOREIGN KEY(menu_item_id) REFERENCES menu_items(id)
  );
`);

// Seed initial data if empty
const userCount = db.prepare("SELECT count(*) as count FROM users").get() as { count: number };
if (userCount.count === 0) {
  const insertUser = db.prepare("INSERT INTO users (email, name, role) VALUES (?, ?, ?)");
  insertUser.run("student@university.edu", "Alex Student", "student");
  const vendorId = insertUser.run("vendor@cafe.com", "Chef Mario", "vendor").lastInsertRowid;

  const insertShop = db.prepare("INSERT INTO shops (owner_id, name, description, category) VALUES (?, ?, ?, ?)");
  const shopId = insertShop.run(vendorId, "Central Cafeteria", "Main university dining hall", "Multi-cuisine").lastInsertRowid;

  const insertMenu = db.prepare("INSERT INTO menu_items (shop_id, name, description, price, category) VALUES (?, ?, ?, ?, ?)");
  insertMenu.run(shopId, "Classic Burger", "Beef patty with lettuce and tomato", 5.99, "Main");
  insertMenu.run(shopId, "Veggie Wrap", "Fresh vegetables in a whole wheat wrap", 4.50, "Main");
  insertMenu.run(shopId, "French Fries", "Crispy golden fries", 2.50, "Side");
  insertMenu.run(shopId, "Iced Coffee", "Cold brewed coffee with milk", 3.00, "Beverage");

  // Seed some orders for analytics
  const insertOrder = db.prepare("INSERT INTO orders (user_id, shop_id, status, pickup_slot, total_price, created_at) VALUES (?, ?, ?, ?, ?, ?)");
  const now = new Date();
  for (let i = 0; i < 7; i++) {
    const date = new Date(now);
    date.setDate(date.getDate() - i);
    const dateStr = date.toISOString().split('T')[0];
    insertOrder.run(1, shopId, 'completed', '12:00 - 12:15', Math.floor(Math.random() * 500) + 200, dateStr);
  }
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  const wss = new WebSocketServer({ server: httpServer });
  const PORT = 3000;

  app.use(express.json());

  // WebSocket handling
  const clients = new Map<number, WebSocket>(); // userId -> socket

  wss.on("connection", (ws, req) => {
    console.log("New WS connection");
    // Simple auth: pass userId in query for demo
    const url = new URL(req.url || "", `http://${req.headers.host}`);
    const userId = parseInt(url.searchParams.get("userId") || "0");
    if (userId) clients.set(userId, ws);

    ws.on("close", () => {
      if (userId) clients.delete(userId);
    });
  });

  const broadcastOrderUpdate = (orderId: number, status: string, userId: number, shopId: number) => {
    const message = JSON.stringify({ type: "order_update", orderId, status });
    // Notify student
    const studentWs = clients.get(userId);
    if (studentWs && studentWs.readyState === WebSocket.OPEN) {
      studentWs.send(message);
    }
    // Notify vendor (find vendor by shopId)
    const vendor = db.prepare("SELECT owner_id FROM shops WHERE id = ?").get(shopId) as { owner_id: number };
    const vendorWs = clients.get(vendor.owner_id);
    if (vendorWs && vendorWs.readyState === WebSocket.OPEN) {
      vendorWs.send(message);
    }
  };

  // API Routes
  app.get("/api/shops", (req, res) => {
    const shops = db.prepare("SELECT * FROM shops").all();
    res.json(shops);
  });

  app.get("/api/shops/:id/menu", (req, res) => {
    const menu = db.prepare("SELECT * FROM menu_items WHERE shop_id = ?").all(req.params.id);
    res.json(menu);
  });

  app.get("/api/menu", (req, res) => {
    const menu = db.prepare(`
      SELECT mi.*, s.name as shop_name 
      FROM menu_items mi 
      JOIN shops s ON mi.shop_id = s.id
    `).all();
    res.json(menu);
  });

  app.post("/api/orders", (req, res) => {
    const { userId, shopId, items, pickupSlot, totalPrice } = req.body;
    const insertOrder = db.prepare("INSERT INTO orders (user_id, shop_id, pickup_slot, total_price) VALUES (?, ?, ?, ?)");
    const info = insertOrder.run(userId, shopId, pickupSlot, totalPrice);
    const orderId = info.lastInsertRowid;

    const insertItem = db.prepare("INSERT INTO order_items (order_id, menu_item_id, quantity, price) VALUES (?, ?, ?, ?)");
    for (const item of items) {
      insertItem.run(orderId, item.id, item.quantity, item.price);
    }

    broadcastOrderUpdate(Number(orderId), "pending", userId, shopId);
    res.json({ id: orderId, status: "pending" });
  });

  app.get("/api/orders/user/:userId", (req, res) => {
    const orders = db.prepare(`
      SELECT o.*, s.name as shop_name 
      FROM orders o 
      JOIN shops s ON o.shop_id = s.id 
      WHERE o.user_id = ? 
      ORDER BY o.created_at DESC
    `).all(req.params.userId) as any[];

    for (const order of orders) {
      order.items = db.prepare(`
        SELECT oi.*, mi.name 
        FROM order_items oi 
        JOIN menu_items mi ON oi.menu_item_id = mi.id 
        WHERE oi.order_id = ?
      `).all(order.id);
    }
    res.json(orders);
  });

  app.get("/api/orders/shop/:shopId", (req, res) => {
    const orders = db.prepare(`
      SELECT o.*, u.name as user_name 
      FROM orders o 
      JOIN users u ON o.user_id = u.id 
      WHERE o.shop_id = ? 
      ORDER BY o.created_at DESC
    `).all(req.params.shopId) as any[];

    for (const order of orders) {
      order.items = db.prepare(`
        SELECT oi.*, mi.name 
        FROM order_items oi 
        JOIN menu_items mi ON oi.menu_item_id = mi.id 
        WHERE oi.order_id = ?
      `).all(order.id);
    }
    res.json(orders);
  });

  app.patch("/api/orders/:id/status", (req, res) => {
    const { status } = req.body;
    const order = db.prepare("SELECT user_id, shop_id FROM orders WHERE id = ?").get(req.params.id) as { user_id: number, shop_id: number };
    db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(status, req.params.id);
    broadcastOrderUpdate(Number(req.params.id), status, order.user_id, order.shop_id);
    res.json({ success: true });
  });

  app.get("/api/analytics/sales/:shopId", (req, res) => {
    const sales = db.prepare(`
      SELECT date(created_at) as date, SUM(total_price) as total 
      FROM orders 
      WHERE shop_id = ? AND status = 'completed'
      GROUP BY date(created_at)
      LIMIT 7
    `).all(req.params.shopId);
    res.json(sales);
  });

  app.post("/api/menu", (req, res) => {
    const { shopId, name, description, price, category, is_available } = req.body;
    const info = db.prepare("INSERT INTO menu_items (shop_id, name, description, price, category, is_available) VALUES (?, ?, ?, ?, ?, ?)")
      .run(shopId, name, description, price, category, is_available ? 1 : 0);
    res.json({ id: info.lastInsertRowid });
  });

  app.patch("/api/menu/:id", (req, res) => {
    const { name, description, price, category, is_available } = req.body;
    db.prepare(`
      UPDATE menu_items 
      SET name = ?, description = ?, price = ?, category = ?, is_available = ? 
      WHERE id = ?
    `).run(name, description, price, category, is_available ? 1 : 0, req.params.id);
    res.json({ success: true });
  });

  app.delete("/api/menu/:id", (req, res) => {
    db.prepare("DELETE FROM menu_items WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
