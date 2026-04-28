const express = require('express');
const router = express.Router();
const multer = require('multer');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { verifyToken } = require('../middleware/auth');
const db = require('../db');
require('dotenv').config();

// --- Multer Configuration ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g, '_'))
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, 
    fileFilter: (req, file, cb) => {
        if (file.mimetype !== 'application/pdf') {
            return cb(new Error('Only PDF files are allowed!'), false);
        }
        cb(null, true);
    }
});

// 1. LOGIN
router.post('/login', async (req, res) => {
    try {
        const { university_id, password } = req.body;
        const [users] = await db.query('SELECT * FROM users WHERE university_id = ?', [university_id]);
        if (users.length > 0) {
            const user = users[0];
            const isMatch = await bcrypt.compare(password, user.password);
            if (isMatch) {
                const token = jwt.sign({ id: user.id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '24h' });
                delete user.password;
                res.json({ success: true, token, user });
            } else res.status(401).json({ success: false, message: "Invalid Credentials" });
        } else res.status(401).json({ success: false, message: "User not found" });
    } catch (error) { res.status(500).json({ error: "Server Error" }); }
});

// 2. SIGNUP
router.post('/signup', async (req, res) => {
    try {
        const { full_name, department, university_id, batch, email, password } = req.body;
        const [existing] = await db.query('SELECT * FROM users WHERE university_id = ?', [university_id]);
        if (existing.length > 0) return res.status(400).json({ success: false, message: "User exists!" });
        const hashedPassword = await bcrypt.hash(password, 10);
        await db.query(
            'INSERT INTO users (full_name, department, university_id, batch, email, password, role) VALUES (?, ?, ?, ?, ?, ?, "student")',
            [full_name, department, university_id, batch, email, hashedPassword]
        );
        res.json({ success: true, message: "Registration Successful!" });
    } catch (error) { res.status(500).json({ success: false, message: "Server Error" }); }
});

// 3. GET ROOMS (Public)
router.get('/rooms', async (req, res) => {
    try {
        const { vacancy } = req.query; 
        let sql = 'SELECT * FROM rooms';
        let params = [];
        if (vacancy) {
            sql += ' WHERE (capacity - current_occupancy) = ? AND status = "available"';
            params.push(vacancy);
        }
        const [rooms] = await db.query(sql, params);
        res.json(rooms);
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// 4. GET MY GROUP (Protected)
router.get('/my-group/:userId', verifyToken, async (req, res) => {
    try {
        const [userResult] = await db.query('SELECT group_id FROM users WHERE id = ?', [req.params.userId]);
        const groupId = userResult[0]?.group_id;
        if (!groupId) return res.json({ hasGroup: false });
        const [groupResult] = await db.query('SELECT * FROM `groups` WHERE id = ?', [groupId]);
        const [members] = await db.query('SELECT full_name, university_id, batch, role, id, cgpa, result_pdf FROM users WHERE group_id = ?', [groupId]);
        res.json({ hasGroup: true, group: groupResult[0], members: members });
    } catch (error) { res.status(500).json({ error: "Server Error" }); }
});

// 5. CREATE GROUP (Protected)
router.post('/create-group', verifyToken, async (req, res) => {
    try {
        const { leader_id, batch } = req.body;
        const groupCode = "G-" + Math.floor(1000 + Math.random() * 9000);
        const [result] = await db.query('INSERT INTO `groups` (group_code, leader_id, batch) VALUES (?, ?, ?)', [groupCode, leader_id, batch]);
        await db.query('UPDATE users SET group_id = ? WHERE id = ?', [result.insertId, leader_id]);
        res.json({ success: true, groupCode: groupCode });
    } catch (error) { res.status(500).json({ success: false }); }
});

// 6. JOIN GROUP (Protected)
router.post('/join-group', verifyToken, async (req, res) => {
    try {
        const { user_id, group_code } = req.body;
        const [groups] = await db.query('SELECT * FROM `groups` WHERE group_code = ?', [group_code]);
        if (groups.length === 0) return res.json({ success: false, message: "Invalid Code" });
        const [members] = await db.query('SELECT * FROM users WHERE group_id = ?', [groups[0].id]);
        if (members.length >= 4) return res.json({ success: false, message: "Group Full" });
        await db.query('UPDATE users SET group_id = ? WHERE id = ?', [groups[0].id, user_id]);
        res.json({ success: true, message: "Joined!" });
    } catch (error) { res.status(500).json({ success: false }); }
});

// 7. APPLY (Protected + Multi-file)
router.post('/apply', verifyToken, upload.any(), async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { group_id, pref_1, pref_2, pref_3, pref_4 } = req.body;
        const [existing] = await connection.query('SELECT id FROM applications WHERE group_id = ?', [group_id]);
        if (existing.length > 0) return res.status(400).json({ success: false, message: "Already applied!" });

        await connection.beginTransaction();
        const files = req.files || [];
        const [members] = await connection.query('SELECT id FROM users WHERE group_id = ?', [group_id]);
        let totalCgpa = 0;
        for (const member of members) {
            const cgpaValue = req.body[`member_${member.id}_cgpa`];
            const file = files.find(f => f.fieldname === `member_${member.id}_pdf`);
            if (!file) throw new Error("Missing PDF");
            totalCgpa += parseFloat(cgpaValue);
            await connection.query('UPDATE users SET cgpa = ?, result_pdf = ? WHERE id = ?', [cgpaValue, file.path, member.id]);
        }
        await connection.query('INSERT INTO applications (group_id, pref_room_1, pref_room_2, pref_room_3, pref_room_4, group_size, avg_cgpa, status) VALUES (?,?,?,?,?,?,?, "pending")', [group_id, pref_1, pref_2, pref_3, pref_4, members.length, totalCgpa/members.length]);
        await connection.query('UPDATE `groups` SET is_locked = TRUE WHERE id = ?', [group_id]);
        await connection.commit();
        res.json({ success: true });
    } catch (error) { await connection.rollback(); res.status(400).json({ message: error.message }); }
    finally { connection.release(); }
});

// 8. STATUS CHECK
router.get('/student/status/:userId', verifyToken, async (req, res) => {
    try {
        const [alloc] = await db.query('SELECT r.room_number FROM allocations a JOIN rooms r ON a.room_id = r.id WHERE a.user_id = ?', [req.params.userId]);
        if (alloc.length > 0) return res.json({ status: 'approved', room: alloc[0].room_number });
        const [user] = await db.query('SELECT group_id FROM users WHERE id = ?', [req.params.userId]);
        if (user[0]?.group_id) {
            const [app] = await db.query('SELECT status FROM applications WHERE group_id = ?', [user[0].group_id]);
            if (app.length > 0) return res.json({ status: app[0].status, room: null });
        }
        res.json({ status: 'none' });
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

// 9. PROFILE DATA
router.get('/user/:userId', verifyToken, async (req, res) => {
    try {
        const [user] = await db.query('SELECT full_name, university_id, batch, email FROM users WHERE id = ?', [req.params.userId]);
        res.json(user[0]);
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

// 10. UPDATE PASSWORD
router.put('/user/update-password/:userId', verifyToken, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        const [user] = await db.query('SELECT password FROM users WHERE id = ?', [req.params.userId]);
        const isMatch = await bcrypt.compare(currentPassword, user[0].password);
        if (!isMatch) return res.status(401).json({ message: "Incorrect password" });
        const hashed = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE users SET password = ? WHERE id = ?', [hashed, req.params.userId]);
        res.json({ success: true });
    } catch (error) { res.status(500).json({ error: "Error" }); }
});

module.exports = router;