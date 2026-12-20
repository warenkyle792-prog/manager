// VELCOR seed — realistic demo data matching the design mock.
const bcrypt = require('bcryptjs');
const { db, setSetting } = require('./db');

function seed() {
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count > 0) return;

  const hash = (p) => bcrypt.hashSync(p, 10);

  const clients = [
    ['Velcor Bakery','velcor-bakery','bakery.velcor.com','Bakery','Growth','Active','["orders","products","customers","payments","reports","settings"]','bakery@velcor.com','+254 700 111 001'],
    ['Velcor Restaurant','velcor-restaurant','restaurant.velcor.com','Restaurant','Growth','Active','["orders","products","customers","payments","reports","settings"]','restaurant@velcor.com','+254 700 111 002'],
    ['Velcor Travels','velcor-travels','travels.velcor.com','Travel','Scale','Active','["orders","customers","payments","reports","settings"]','travels@velcor.com','+254 700 111 003'],
    ['Velcor Shop','velcor-shop','shop.velcor.com','Retail','Starter','Active','["orders","products","customers","payments","reports","settings"]','shop@velcor.com','+254 700 111 004'],
    ['EventTracker','eventtracker','eventtracker.com','Events','Growth','Active','["orders","customers","payments","reports","settings"]','hello@eventtracker.com','+254 700 111 005'],
    ['Velcor Fitness','velcor-fitness','fitness.velcor.com','Fitness','Starter','Active','["orders","customers","payments","reports","settings"]','fitness@velcor.com','+254 700 111 006'],
    ['Velcor Pharmacy','velcor-pharmacy','pharmacy.velcor.com','Pharmacy','Scale','Active','["orders","products","customers","payments","reports","settings"]','pharmacy@velcor.com','+254 700 111 007'],
    ['Velcor Salon','velcor-salon','salon.velcor.com','Beauty','Starter','Active','["orders","customers","payments","reports","settings"]','salon@velcor.com','+254 700 111 008'],
    ['Velcor Logistics','velcor-logistics','logistics.velcor.com','Logistics','Scale','Active','["orders","customers","payments","reports","settings"]','logistics@velcor.com','+254 700 111 009'],
    ['Velcor Academy','velcor-academy','academy.velcor.com','Education','Growth','Active','["orders","customers","payments","reports","settings"]','academy@velcor.com','+254 700 111 010'],
    ['Velcor Real Estate','velcor-realestate','realestate.velcor.com','Real Estate','Scale','Pending','["orders","customers","payments","reports","settings"]','realestate@velcor.com','+254 700 111 011'],
    ['Velcor Café','velcor-cafe','cafe.velcor.com','Café','Starter','Suspended','["orders","products","customers","payments","reports","settings"]','cafe@velcor.com','+254 700 111 012'],
  ];
  const insC = db.prepare('INSERT INTO clients (name,slug,domain,business_type,plan,status,modules,contact_email,phone) VALUES (?,?,?,?,?,?,?,?,?)');
  const clientIds = [];
  for (const c of clients) { const r = insC.run(...c); clientIds.push(Number(r.lastInsertRowid)); }

  // Users
  const insU = db.prepare('INSERT INTO users (email,password_hash,name,role,client_id,permissions) VALUES (?,?,?,?,?,?)');
  insU.run('admin@velcor.com', hash('Admin@123'), 'Waren Kyle', 'SUPER_ADMIN', null, '["*"]');
  insU.run('staff@velcor.com', hash('Staff@123'), 'Amina Otieno', 'VELCOR_STAFF', null, '["clients:view","websites:view","orders:view","logs:view"]');
  insU.run('bakery@velcor.com', hash('Client@123'), 'Bakery Owner', 'CLIENT_OWNER', clientIds[0], '["*"]');
  insU.run('shop@velcor.com', hash('Client@123'), 'Shop Owner', 'CLIENT_OWNER', clientIds[3], '["*"]');
  insU.run('restaurant@velcor.com', hash('Client@123'), 'Restaurant Owner', 'CLIENT_OWNER', clientIds[1], '["*"]');
  insU.run('travels@velcor.com', hash('Client@123'), 'Travels Owner', 'CLIENT_OWNER', clientIds[2], '["*"]');
  insU.run('events@velcor.com', hash('Client@123'), 'Events Owner', 'CLIENT_OWNER', clientIds[4], '["*"]');
  insU.run('bakerystaff@velcor.com', hash('Client@123'), 'Bakery Staff', 'CLIENT_STAFF', clientIds[0], '["orders:view","orders:update","products:view"]');

  // Websites
  const insW = db.prepare('INSERT INTO websites (client_id,name,domain,status,visitors,revenue,growth) VALUES (?,?,?,?,?,?,?)');
  const sites = [
    [0,'Velcor Bakery','bakery.velcor.com','Online',8500,245000,22],
    [1,'Velcor Restaurant','restaurant.velcor.com','Online',6200,198000,14],
    [2,'Velcor Travels','travels.velcor.com','Online',6700,176000,19],
    [3,'Velcor Shop','shop.velcor.com','Online',5400,142000,11],
    [4,'EventTracker','eventtracker.com','Online',5100,98000,15],
    [5,'Velcor Fitness','fitness.velcor.com','Online',3200,64000,8],
    [6,'Velcor Pharmacy','pharmacy.velcor.com','Online',4100,88000,9],
    [7,'Velcor Salon','salon.velcor.com','Online',2800,52000,6],
    [8,'Velcor Logistics','logistics.velcor.com','Online',1900,71000,4],
    [9,'Velcor Academy','academy.velcor.com','Online',3600,59000,7],
    [10,'Velcor Real Estate','realestate.velcor.com','Pending',0,0,0],
    [11,'Velcor Café','cafe.velcor.com','Suspended',1200,18000,-3],
  ];
  const siteIds = [];
  for (const s of sites) { const r = insW.run(clientIds[s[0]], s[1], s[2], s[3], s[4], s[5], s[6]); siteIds.push(Number(r.lastInsertRowid)); }

  // Orders
  const insO = db.prepare('INSERT INTO orders (client_id,website_id,ref,customer_name,customer_email,items,total,status) VALUES (?,?,?,?,?,?,?,?)');
  const names = ['Grace Mwangi','Brian Omondi','Faith Achieng','David Kiprop','Mary Wanjiru','Peter Njoroge','Lucy Chebet','James Mutua','Anne Nyambura','Kevin Maina','Sarah Kerubo','Tom Ochieng'];
  const statuses = ['Pending','Processing','Completed','Cancelled','Completed','Processing','Pending','Completed','Completed','Processing','Pending','Completed'];
  const totals = [12500, 8400, 15200, 9600, 21000, 7300, 11800, 16400, 8900, 13400, 6700, 18900];
  for (let i=0;i<48;i++){
    const ci = i % 5;
    const ref = 'EVT-' + (7845 - i);
    const items = JSON.stringify([{name:'Signature Package', qty:1, price: totals[i%12]}]);
    insO.run(clientIds[ci], siteIds[ci], ref, names[i%12], names[i%12].toLowerCase().replace(' ','.')+'@mail.com', items, totals[i%12], statuses[i%12]);
  }

  // Products
  const insP = db.prepare('INSERT INTO products (client_id,name,sku,price,stock,category,status) VALUES (?,?,?,?,?,?,?)');
  const prods = [
    [0,'Chocolate Celebration Cake','BK-001',4500,24,'Cakes','Active'],
    [0,'Butter Croissant Box','BK-002',1200,60,'Pastries','Active'],
    [0,'Sourdough Loaf','BK-003',650,40,'Breads','Active'],
    [1,'Grilled Nyama Platter','RS-001',2800,18,'Mains','Active'],
    [1,'Pilau Special','RS-002',1500,35,'Mains','Active'],
    [3,'Velcor Hoodie','SH-001',3200,45,'Apparel','Active'],
    [3,'Canvas Tote Bag','SH-002',950,80,'Accessories','Active'],
    [6,'Vitamin C Serum','PH-001',2400,30,'Skincare','Active'],
    [6,'Omega-3 Capsules','PH-002',1800,55,'Supplements','Low Stock'],
  ];
  for (const p of prods) insP.run(clientIds[p[0]], p[1], p[2], p[3], p[4], p[5], p[6]);

  // Customers
  const insCu = db.prepare('INSERT INTO customers (client_id,name,email,phone,total_spent,orders_count) VALUES (?,?,?,?,?,?)');
  for (let i=0;i<24;i++){
    const ci = i % 5;
    insCu.run(clientIds[ci], names[i%12], names[i%12].toLowerCase().replace(' ','.')+'@mail.com', '+254 7'+String(10000000+i*137), 5000+(i*2300)%40000, 1+(i%6));
  }

  // Payments
  const insPay = db.prepare('INSERT INTO payments (client_id,order_id,amount,method,status) VALUES (?,?,?,?,?)');
  for (let i=0;i<20;i++){ const ci=i%5; insPay.run(clientIds[ci], null, totals[i%12], i%3===0?'Card':(i%3===1?'M-Pesa':'Bank'), i%7===0?'Pending':'Paid'); }

  // Notifications for super admin (id=1)
  const insN = db.prepare('INSERT INTO notifications (user_id,title,message) VALUES (?,?,?)');
  insN.run(1,'New client registered','Velcor Shop joined VELCOR Admin System');
  insN.run(1,'Payment received','KSh 12,500 received from Velcor Bakery');
  insN.run(1,'Order completed','Order #EVT-7845 completed on EventTracker');
  insN.run(1,'Website updated','Velcor Restaurant content updated');
  insN.run(1,'Admin login','Waren Kyle signed in from Nairobi');

  // Audit seed
  const insA = db.prepare('INSERT INTO audit_logs (user_id,client_id,action,details,ip) VALUES (?,?,?,?,?)');
  insA.run(1,null,'LOGIN','Waren Kyle signed in','197.232.10.4');
  insA.run(1,clientIds[3],'CLIENT_CREATED','Velcor Shop created','197.232.10.4');
  insA.run(1,clientIds[0],'ORDER_STATUS','Order #EVT-7845 marked Completed','197.232.10.4');
  insA.run(1,null,'PAYMENT_RECEIVED','KSh 12,500','197.232.10.4');
  insA.run(1,clientIds[1],'WEBSITE_UPDATED','Velcor Restaurant updated','197.232.10.4');

  setSetting('system_name','VELCOR Admin System');
  setSetting('support_email','support@velcor.com');
  setSetting('maintenance_mode','off');
  setSetting('session_hours','8');
  console.log('Seed complete: 12 clients, 12 websites, 48 orders, 8 users');
}
seed();
