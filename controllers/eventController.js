const db = require('../db');

const normalizeEvent = (event) => {
    const createdAt = event.created_at ? new Date(event.created_at).getTime() : Date.now();

    return {
        ...event,
        created_at: Number.isNaN(createdAt) ? Date.now() : createdAt
    };
};

// 1. Ambil semua event untuk ditampilkan ke Student
exports.getAllEvents = (req, res) => {
    const query = "SELECT * FROM events ORDER BY COALESCE(created_at, id) DESC";
    db.all(query, [], (err, results) => {
        if (err) return res.status(500).json({ message: err.message });
        res.json(results.map(normalizeEvent));
    });
};

exports.createEvent = (req, res) => {
    const { name, date, time, location, description, status } = req.body;
    const createdAt = new Date().toISOString();

    if (!name) {
        return res.status(400).json({ message: "Nama agenda wajib diisi" });
    }

    const query = `
        INSERT INTO events (name, date, time, location, description, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    db.run(query, [
        name,
        date || null,
        time || null,
        location || null,
        description || null,
        status || 'Open',
        createdAt
    ], function (err) {
        if (err) return res.status(500).json({ message: err.message });

        res.status(201).json({
            id: this.lastID,
            name,
            date: date || null,
            time: time || null,
            location: location || null,
            description: description || null,
            status: status || 'Open',
            created_at: new Date(createdAt).getTime()
        });
    });
};

const mapParticipant = (participant) => ({
    id: participant.id,
    event_id: participant.event_id,
    eventId: participant.event_id,
    name: participant.student_name,
    student_name: participant.student_name,
    studentName: participant.student_name,
    student_id: participant.student_id,
    studentId: participant.student_id,
    user_email: participant.user_email,
    userEmail: participant.user_email,
    joined_at: participant.joined_at,
    joinedAt: participant.joined_at
});

exports.getSyncData = (req, res) => {
    const eventsQuery = "SELECT * FROM events ORDER BY COALESCE(created_at, id) DESC";
    const participantsQuery = `
        SELECT ep.id, ep.event_id, ep.student_name, ep.student_id, ep.user_email, ep.joined_at
        FROM event_participants
        ep
        INNER JOIN events e ON e.id = ep.event_id
        ORDER BY ep.joined_at DESC
    `;

    db.all(eventsQuery, [], (eventsErr, events) => {
        if (eventsErr) return res.status(500).json({ message: eventsErr.message });

        db.all(participantsQuery, [], (participantsErr, participants) => {
            if (participantsErr) return res.status(500).json({ message: participantsErr.message });

            const participantsByEventId = participants.reduce((groups, participant) => {
                const eventId = String(participant.event_id);
                if (!groups[eventId]) groups[eventId] = [];
                groups[eventId].push(mapParticipant(participant));
                return groups;
            }, {});

            res.json({
                events: events.map((event) => ({
                    ...normalizeEvent(event),
                    participants: participantsByEventId[String(event.id)] || []
                })),
                participants: participants.map(mapParticipant),
                generated_at: new Date().toISOString()
            });
        });
    });
};

// 2. Student mendaftar ke Event
exports.joinEvent = (req, res) => {
    const eventId = req.body.eventId || req.body.event_id || req.params.id;
    const userEmail = req.body.userEmail || req.body.user_email || req.body.email;
    const studentName = req.body.studentName || req.body.student_name || req.body.name || req.body.username;
    const studentId = req.body.studentId || req.body.student_id || req.body.nim;

    if (!eventId || !userEmail || !studentName || !studentId) {
        return res.status(400).json({
            message: "eventId, userEmail, studentName, dan studentId wajib diisi"
        });
    }

    // Cek apakah sudah pernah mendaftar
    const checkQuery = "SELECT * FROM event_participants WHERE event_id = ? AND user_email = ?";
    db.get(checkQuery, [eventId, userEmail], (err, result) => {
        if (err) return res.status(500).json({ message: err.message });

        if (result) {
            return res.status(200).json({
                message: "Anda sudah terdaftar di agenda ini.",
                participantId: result.id,
                alreadyRegistered: true
            });
        }

        db.get("SELECT name FROM events WHERE id = ?", [eventId], (err, event) => {
            if (err) return res.status(500).json({ message: err.message });
            if (!event) return res.status(404).json({ message: "Agenda tidak ditemukan" });

            // Masukkan data pendaftaran
            const insertQuery = "INSERT INTO event_participants (event_id, user_email, student_name, student_id) VALUES (?, ?, ?, ?)";
            db.run(insertQuery, [eventId, userEmail, studentName, studentId], function (err) {
                if (err) return res.status(500).json({ message: err.message });

                const insertNotif = "INSERT INTO notifications (title, message, target, is_read) VALUES (?, ?, ?, 0)";
                const notifMsg = `${studentName} telah mendaftar ke agenda: ${event.name}`;

                db.run(insertNotif, ["Pendaftaran Baru", notifMsg, "ADMIN"], (err) => {
                    if (err) console.error("Notification Error:", err.message);
                });

                res.json({
                    message: "Berhasil mendaftar agenda!",
                    participantId: this.lastID
                });
            });
        });
    });
};

// 3. Ambil agenda yang sudah diikuti oleh user tertentu
exports.getJoinedEvents = (req, res) => {
    const { email } = req.params;
    const query = `
        SELECT e.* FROM events e 
        JOIN event_participants ep ON e.id = ep.event_id 
        WHERE ep.user_email = ?`;

    db.all(query, [email], (err, results) => {
        if (err) return res.status(500).json({ message: err.message });
        res.json(results);
    });
};

// 4. Update Event (Biasanya dipanggil oleh Admin)
exports.updateEvent = (req, res) => {
    const eventId = req.params.id;
    const { name, date, time, location, description, status } = req.body;

    const sql = `
        UPDATE events SET
            name = ?,
            date = ?,
            time = ?,
            location = ?,
            description = ?,
            status = ?
        WHERE id = ?
    `;

    db.run(sql, [name, date, time, location, description, status, eventId], function (err) {
        if (err) return res.status(500).json({ message: err.message });

        if (this.changes === 0) {
            return res.status(404).json({ message: "Gagal update: ID tidak ditemukan" });
        }

        res.status(200).json({
            message: "Update berhasil",
            id: eventId,
            name,
            date,
            time,
            location,
            description,
            status
        });
    });
};

exports.deleteEvent = (req, res) => {
    const eventId = req.params.id || req.body.id || req.body.eventId || req.body.event_id || req.query.id || req.query.eventId || req.query.event_id;

    console.log("=================================");
    console.log("DELETE EVENT DIPANGGIL");
    console.log("Method :", req.method);
    console.log("URL    :", req.originalUrl);
    console.log("Params :", req.params);
    console.log("Body   :", req.body);
    console.log("Query  :", req.query);
    console.log("ID     :", eventId);
    console.log("=================================");

    if (!eventId) {
        return res.status(400).json({
            message: "Event ID wajib diisi"
        });
    }

    // Cek apakah event ada
    db.get(
        "SELECT * FROM events WHERE id = ?",
        [eventId],
        (err, row) => {
            if (err) {
                console.error("SELECT ERROR:", err);
                return res.status(500).json({
                    message: err.message
                });
            }

            console.log("DATA EVENT DITEMUKAN:");
            console.log(row);

            if (!row) {
                return res.status(404).json({
                    message: "Agenda tidak ditemukan di database",
                    eventId: eventId
                });
            }

            // Hapus peserta terlebih dahulu
            db.run(
                "DELETE FROM event_participants WHERE event_id = ?",
                [eventId],
                (err) => {
                    if (err) {
                        console.error("DELETE PARTICIPANTS ERROR:", err);
                        return res.status(500).json({
                            message: err.message
                        });
                    }

                    // Hapus event
                    db.run(
                        "DELETE FROM events WHERE id = ?",
                        [eventId],
                        function (err) {
                            if (err) {
                                console.error("DELETE EVENT ERROR:", err);
                                return res.status(500).json({
                                    message: err.message
                                });
                            }

                            console.log("ROWS DELETED:", this.changes);

                            if (this.changes === 0) {
                                return res.status(404).json({
                                    message: "Agenda tidak ditemukan saat proses delete",
                                    eventId: eventId
                                });
                            }

                            console.log("EVENT BERHASIL DIHAPUS:", eventId);

                            res.status(200).json({
                                message: "Agenda berhasil dihapus",
                                eventId: eventId
                            });
                        }
                    );
                }
            );
        }
    );
};

exports.cancelEvent = (req, res) => {
    const { id } = req.params;

    db.run("UPDATE events SET status = ? WHERE id = ?", ['Cancelled', id], function (err) {
        if (err) return res.status(500).json({ message: err.message });

        if (this.changes === 0) {
            return res.status(404).json({ message: "Agenda tidak ditemukan" });
        }

        res.json({
            message: "Agenda berhasil dibatalkan",
            eventId: Number(id),
            status: 'Cancelled'
        });
    });
};

// 5. Mengambil daftar siswa yang mendaftar pada suatu event
exports.getEventParticipants = (req, res) => {
    const { id } = req.params; // ID Event
    const query = `
        SELECT ep.id, ep.event_id, ep.student_name, ep.student_id, ep.user_email, ep.joined_at 
        FROM event_participants ep
        INNER JOIN events e ON e.id = ep.event_id
        WHERE ep.event_id = ?
        ORDER BY ep.joined_at DESC
    `;

    db.all(query, [id], (err, results) => {
        if (err) return res.status(500).json({ message: err.message });
        res.json(results.map(mapParticipant)); // Kirim daftar siswa ke Android
    });
};
