const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { verifyToken, verifyAdmin } = require('../middleware/auth');
const db = require('../db');
require('dotenv').config();

const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
});

async function sendAllocationEmail(email, name, room) {
    const mailOptions = {
        from: '"SeatSync Admin" <no-reply@cuet.ac.bd>',
        to: email,
        subject: 'Hall Room Allocated!',
        html: `<h4>Hello ${name},</h4><p>Congratulations! You have been allocated <b>Room ${room}</b>.</p>`
    };
    try { await transporter.sendMail(mailOptions); } catch (err) { console.error("Email failed"); }
}

// A. LOGIN
router.post('/login', async (req, res) => {
    try {
        const { university_id, password } = req.body;
        const [admins] = await db.query('SELECT * FROM users WHERE university_id = ? AND role = "admin"', [university_id]);
        
        if (admins.length > 0) {
            const admin = admins[0];
            // SPECIAL CASE: Check for plain text "admin123" as per your SQL requirement
            const isMatch = (password === admin.password); 

            if (isMatch) {
                const token = jwt.sign({ id: admin.id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '24h' });
                res.json({ success: true, token, user: admin });
            } else res.status(401).json({ message: "Invalid Password" });
        } else res.status(401).json({ message: "Admin not found" });
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

// B. VERIFY APP
router.post('/verify-app/:appId', verifyToken, verifyAdmin, async (req, res) => {
    try {
        await db.query('UPDATE applications SET status = ? WHERE id = ?', [req.body.status, req.params.appId]);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ success: false }); }
});

// C. GET APPS
router.get('/applications', verifyToken, verifyAdmin, async (req, res) => {
    try {
        const sql = `SELECT apps.*, g.group_code, (SELECT AVG(cgpa) FROM users WHERE group_id = g.id) as avg_cgpa 
                     FROM applications apps JOIN \`groups\` g ON apps.group_id = g.id 
                     WHERE apps.status IN ('pending', 'verified')`;
        const [apps] = await db.query(sql);
        res.json(apps);
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

// D. AUTO-ALLOCATE (Priority Batch + CGPA)
router.post('/auto-allocate', verifyToken, verifyAdmin, async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const groupSizes = [4, 3, 2, 1];
        for (let size of groupSizes) {
            const [apps] = await connection.query(`
                SELECT a.*, AVG(CASE WHEN u.batch = '2020' THEN 5 WHEN u.batch = '2021' THEN 4 WHEN u.batch = '2022' THEN 3 WHEN u.batch = '2023' THEN 2 WHEN u.batch = '2024' THEN 1 ELSE 0 END) as batch_score, AVG(u.cgpa) as avg_merit
                FROM applications a JOIN users u ON a.group_id = u.group_id
                WHERE a.status = 'verified' AND a.group_size = ?
                GROUP BY a.id ORDER BY batch_score DESC, avg_merit DESC`, [size]);

            for (let app of apps) {
                const prefs = [app.pref_room_1, app.pref_room_2, app.pref_room_3, app.pref_room_4];
                let roomAllocated = null;
                for (let rNo of prefs) {
                    if (!rNo) continue;
                    const [rooms] = await connection.query('SELECT * FROM rooms WHERE room_number = ? AND (capacity - current_occupancy) >= ? AND status = "available" LIMIT 1 FOR UPDATE', [rNo, size]);
                    if (rooms.length > 0) { roomAllocated = rooms[0]; break; }
                }
                if (!roomAllocated) {
                    const [any] = await connection.query('SELECT * FROM rooms WHERE (capacity - current_occupancy) >= ? AND status = "available" LIMIT 1 FOR UPDATE', [size]);
                    if (any.length > 0) roomAllocated = any[0];
                }
                if (roomAllocated) {
                    const [mems] = await connection.query('SELECT id, full_name, email FROM users WHERE group_id = ?', [app.group_id]);
                    for (let m of mems) {
                        await connection.query('INSERT INTO allocations (user_id, room_id) VALUES (?,?)', [m.id, roomAllocated.id]);
                        await connection.query('UPDATE rooms SET current_occupancy = current_occupancy + 1 WHERE id = ?', [roomAllocated.id]);
                        await sendAllocationEmail(m.email, m.full_name, roomAllocated.room_number);
                    }
                    await connection.query('UPDATE applications SET status = "approved" WHERE id = ?', [app.id]);
                }
            }
        }
        await connection.commit(); res.json({ success: true });
    } catch (err) { await connection.rollback(); res.status(500).json({ message: err.message }); }
    finally { connection.release(); }
});

// E. ADD ROOM
router.post('/add-room', verifyToken, verifyAdmin, async (req, res) => {
    try {
        const { room_number, floor, capacity } = req.body;
        await db.query('INSERT INTO rooms (room_number, floor, capacity, current_occupancy, status) VALUES (?,?,?,0,"available")', [room_number, floor, capacity]);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ success: false }); }
});

// F. GROUP DOCS
router.get('/group-docs/:groupId', verifyToken, verifyAdmin, async (req, res) => {
    try {
        const [docs] = await db.query('SELECT full_name, university_id, cgpa, result_pdf FROM users WHERE group_id = ?', [req.params.groupId]);
        res.json(docs);
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

module.exports = router;