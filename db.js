const sqlite3 = require('sqlite3').verbose();

const db = new sqlite3.Database('./exora.db', (err) => {
    if (err) console.error("Database Error:", err.message);
    else console.log("Terhubung ke SQLite: exora.db");
});

db.configure('busyTimeout', 5000);

module.exports = db;
