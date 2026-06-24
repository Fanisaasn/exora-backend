const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const os = require('os');
const db = require('./db');
const eventRoutes = require('./routes/eventRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

const getLanAddresses = () => {
    const interfaces = os.networkInterfaces();
    return Object.values(interfaces)
        .flat()
        .filter((net) => net && net.family === 'IPv4' && !net.internal)
        .map((net) => net.address);
};

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.json());

// Log setiap request untuk memudahkan debugging
app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
        const duration = Date.now() - start;
        console.log(`${new Date().toLocaleString()} - [${req.method}] ${req.url} -> ${res.statusCode} (${duration}ms)`);
    });
    next();
});

const addColumnIfMissing = (table, columnDefinition) => {
    db.run(`ALTER TABLE ${table} ADD COLUMN ${columnDefinition}`, (err) => {
        if (err && !err.message.includes('duplicate column name')) {
            console.error(`Migration Error (${table}.${columnDefinition}):`, err.message);
        }
    });
};

// Setup Tabel
db.serialize(() => {
    // Tabel Users
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        username TEXT, 
        email TEXT UNIQUE, 
        password TEXT, 
        role TEXT DEFAULT 'USER'
    )`);

    // Tabel Events (Agenda)
    db.run(`CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        name TEXT NOT NULL, 
        date TEXT, 
        time TEXT, 
        location TEXT, 
        description TEXT, 
        status TEXT DEFAULT 'Open', 
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Tabel Event Participants (Pendaftaran Agenda)
    db.run(`CREATE TABLE IF NOT EXISTS event_participants (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        event_id INTEGER NOT NULL, 
        user_email TEXT, 
        student_name TEXT, 
        student_id TEXT, 
        joined_at DATETIME DEFAULT CURRENT_TIMESTAMP, 
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
    )`);

    // Tabel Notifications (Pemberitahuan Admin)
    db.run(`CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        target TEXT NOT NULL,
        is_read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Tabel About Us (Informasi organisasi)
    db.run(`CREATE TABLE IF NOT EXISTS about_us (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        description TEXT,
        vision TEXT,
        mission TEXT
    )`);

    // Tambah Admin Default (Jika belum ada)
    db.run(`INSERT OR IGNORE INTO users (username, email, password, role) 
            VALUES ('admin', 'admin@exora.com', 'admin123', 'ADMIN')`);

    // Data default About Us agar aplikasi tetap menerima response yang lengkap
    db.run(`INSERT OR IGNORE INTO about_us (id, description, vision, mission)
            VALUES (1, 'Organisasi Exora adalah...', 'Menjadi yang terbaik...', 'Membangun komunitas...')`);

    // Migrasi ringan untuk database lama yang sudah terlanjur dibuat
    addColumnIfMissing('users', 'bio TEXT');
    addColumnIfMissing('users', 'student_id TEXT');
    addColumnIfMissing('events', 'created_at DATETIME');
    addColumnIfMissing('event_participants', 'joined_at DATETIME');
});

// Gunakan Routes Event
app.use('/api', eventRoutes);
app.use('/', eventRoutes);

// Rute Utama (Agar tidak Cannot GET /)
app.get('/', (req, res) => {
    res.send("<h1>Server Exora Backend Berjalan!</h1><p>Gunakan endpoint /api/events atau /login.</p>");
});

app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'exora-backend' });
});

app.get('/debug-events', (req, res) => {
    db.all("SELECT * FROM events", [], (err, rows) => {
        if (err) return res.status(500).json(err);
        res.json(rows);
    });
});

const aboutUsHandler = (req, res) => {
    const defaultInfo = {
        description: "Deskripsi belum diatur",
        vision: "Visi belum diatur",
        mission: "Misi belum diatur"
    };

    db.get("SELECT description, vision, mission FROM about_us LIMIT 1", [], (err, row) => {
        if (err) {
            return res.status(500).json({ message: "Server Error", error: err.message });
        }

        res.json(row || defaultInfo);
    });
};

app.get('/about-us', aboutUsHandler);
app.get('/api/about-us', aboutUsHandler);

// --- ENDPOINT AGENDA ---

// Ambil semua agenda
app.get('/events', (req, res) => {
    db.all("SELECT * FROM events ORDER BY id DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Tambah agenda baru (Admin)
app.post('/events', (req, res) => {
    const { name, date, time, location, description, status } = req.body;
    const createdAt = new Date().toISOString();

    const sql = `INSERT INTO events (name, date, time, location, description, status, created_at) 
                 VALUES (?, ?, ?, ?, ?, ?, ?)`;

    db.run(sql, [name, date, time, location, description, status, createdAt], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({
            id: this.lastID,
            ...req.body,
            created_at: createdAt
        });
    });
});

// --- ENDPOINT LOGIN ---
const registerHandler = (req, res) => {
    const { username, name, email, password, role } = req.body;
    const finalUsername = username || name;
    const finalRole = role || 'USER';

    if (!finalUsername || !email || !password) {
        return res.status(400).json({
            message: "Username, email, dan password wajib diisi"
        });
    }

    const sql = `
        INSERT INTO users (username, email, password, role)
        VALUES (?, ?, ?, ?)
    `;

    db.run(sql, [finalUsername, email, password, finalRole], function (err) {
        if (err) {
            if (err.message.includes('UNIQUE constraint failed')) {
                return res.status(409).json({ message: "Email sudah terdaftar" });
            }

            return res.status(500).json({ message: err.message });
        }

        res.status(201).json({
            message: "Registrasi berhasil",
            user: {
                id: this.lastID,
                username: finalUsername,
                email,
                role: finalRole
            }
        });
    });
};

const loginHandler = (req, res) => {
    const { email, username, password } = req.body;
    const identifier = email || username;

    db.get("SELECT * FROM users WHERE (email = ? OR username = ?) AND password = ?", [identifier, identifier, password], (err, row) => {
        if (err) return res.status(500).json({ message: "Server error" });
        if (row) {
            res.status(200).json({
                token: "token-exora-12345",
                user: row
            });
        } else {
            res.status(401).json({ message: "Email atau Password salah!" });
        }
    });
};

const updateProfileHandler = (req, res) => {
    const { name, username, bio, studentId, student_id, email } = req.body;
    const userEmail = req.user?.email || email;
    const finalUsername = username || name;
    const finalStudentId = studentId || student_id;

    if (!userEmail) {
        return res.status(400).json({ message: "Email wajib diisi" });
    }

    if (!finalUsername && bio === undefined && !finalStudentId) {
        return res.status(400).json({
            message: "Minimal salah satu dari name, bio, atau studentId wajib diisi"
        });
    }

    const updates = [];
    const values = [];

    if (finalUsername) {
        updates.push('username = ?');
        values.push(finalUsername);
    }

    if (bio !== undefined) {
        updates.push('bio = ?');
        values.push(bio);
    }

    if (finalStudentId) {
        updates.push('student_id = ?');
        values.push(finalStudentId);
    }

    values.push(userEmail);

    db.run(`UPDATE users SET ${updates.join(', ')} WHERE email = ?`, values, function (err) {
        if (err) {
            return res.status(500).json({ message: "Error updating profile", error: err.message });
        }

        if (this.changes === 0) {
            return res.status(404).json({ message: "User tidak ditemukan" });
        }

        db.get("SELECT id, username, email, role, bio, student_id FROM users WHERE email = ?", [userEmail], (selectErr, user) => {
            if (selectErr) {
                return res.status(500).json({ message: "Profile updated, but failed to fetch user", error: selectErr.message });
            }

            res.status(200).json({
                message: "Profile updated successfully",
                user: {
                    ...user,
                    name: user.username,
                    studentId: user.student_id
                }
            });
        });
    });
};

app.post('/register', registerHandler);
app.post('/api/register', registerHandler);
app.post('/signup', registerHandler);
app.post('/api/signup', registerHandler);
app.post('/login', loginHandler);
app.post('/api/login', loginHandler);
app.put('/update-profile', updateProfileHandler);
app.put('/api/update-profile', updateProfileHandler);

// Jalankan Server di 0.0.0.0 agar bisa diakses dari HP/Android
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
    getLanAddresses().forEach((address) => {
        console.log(`Akses dari HP/emulator: http://${address}:${PORT}`);
    });
});
