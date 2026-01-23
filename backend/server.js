// SeatSync Backend Server.
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('./db');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// --- Setup Uploads Folder ---
const uploadDir = './uploads';
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
app.use('/uploads', express.static('uploads'));

// --- Configure Multer ---
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, 'uploads/'),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g, '_'))
});
const upload = multer({ storage: storage });

// ==========================================
// STUDENT ROUTES
// ==========================================

// 1. LOGIN
app.post('/api/login', async (req, res) => {
    try {
        const { university_id, password } = req.body;
        const [users] = await db.query('SELECT * FROM users WHERE university_id = ? AND password = ?', [university_id, password]);
        if (users.length > 0) res.json({ success: true, user: users[0] });
        else res.status(401).json({ success: false, message: "Invalid Credentials" });
    } catch (error) { res.status(500).json({ error: "Server Error" }); }
});

// 2. SIGNUP
app.post('/api/signup', async (req, res) => {
    try {
        const { full_name, department, university_id, batch, email, password } = req.body;
        const [existing] = await db.query('SELECT * FROM users WHERE university_id = ?', [university_id]);
        if (existing.length > 0) return res.status(400).json({ success: false, message: "User exists!" });

        await db.query(
            'INSERT INTO users (full_name, department, university_id, batch, email, password, role) VALUES (?, ?, ?, ?, ?, ?, "student")',
            [full_name, department, university_id, batch, email, password]
        );
        res.json({ success: true, message: "Registration Successful!" });
    } catch (error) { res.status(500).json({ success: false, message: "Server Error" }); }
});

// 3. GET ROOMS
app.get('/api/rooms', async (req, res) => {
    try {
        const [rooms] = await db.query('SELECT * FROM rooms');
        res.json(rooms);
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// 4. GET MY GROUP
app.get('/api/my-group/:userId', async (req, res) => {
    try {
        const userId = req.params.userId;
        const [userResult] = await db.query('SELECT group_id FROM users WHERE id = ?', [userId]);
        const groupId = userResult[0]?.group_id;
        if (!groupId) return res.json({ hasGroup: false });

        const [groupResult] = await db.query('SELECT * FROM `groups` WHERE id = ?', [groupId]);
        const [members] = await db.query('SELECT full_name, university_id, batch, role, id, cgpa, result_pdf FROM users WHERE group_id = ?', [groupId]);
        res.json({ hasGroup: true, group: groupResult[0], members: members });
    } catch (error) { res.status(500).json({ error: "Server Error" }); }
});

// 5. CREATE GROUP
app.post('/api/create-group', async (req, res) => {
    try {
        const { leader_id, batch } = req.body;
        const groupCode = "G-" + Math.floor(1000 + Math.random() * 9000);
        const [result] = await db.query('INSERT INTO `groups` (group_code, leader_id, batch) VALUES (?, ?, ?)', [groupCode, leader_id, batch]);
        await db.query('UPDATE users SET group_id = ? WHERE id = ?', [result.insertId, leader_id]);
        res.json({ success: true, groupCode: groupCode });
    } catch (error) { res.status(500).json({ success: false, message: "Error creating group" }); }
});

// 6. JOIN GROUP
app.post('/api/join-group', async (req, res) => {
    try {
        const { user_id, group_code } = req.body;
        const [groups] = await db.query('SELECT * FROM `groups` WHERE group_code = ?', [group_code]);
        if (groups.length === 0) return res.json({ success: false, message: "Invalid Code" });
        
        const group = groups[0];
        const [members] = await db.query('SELECT * FROM users WHERE group_id = ?', [group.id]);
        if (members.length >= 4) return res.json({ success: false, message: "Group Full" });

        await db.query('UPDATE users SET group_id = ? WHERE id = ?', [group.id, user_id]);
        res.json({ success: true, message: "Joined!" });
    } catch (error) { res.status(500).json({ success: false, message: "Server error" }); }
});

// 7. APPLY (UPDATED FOR 4 PREFERENCES)
app.post('/api/apply', upload.any(), async (req, res) => {
    try {
        const { group_id, pref_1, pref_2, pref_3, pref_4 } = req.body;
        const files = req.files || [];

        // 1. Save Application
        await db.query(
            'INSERT INTO applications (group_id, pref_room_1, pref_room_2, pref_room_3, pref_room_4) VALUES (?, ?, ?, ?, ?)', 
            [group_id, pref_1, pref_2, pref_3, pref_4]
        );

        // 2. Lock Group
        await db.query('UPDATE `groups` SET is_locked = TRUE WHERE id = ?', [group_id]);

        // 3. Save CGPA & PDF
        for (const key in req.body) {
            if (key.includes('_cgpa')) {
                const userId = key.split('_')[1]; 
                const cgpa = req.body[key];
                const file = files.find(f => f.fieldname === `member_${userId}_pdf`);
                const pdfPath = file ? file.path : null;

                if (pdfPath) {
                    await db.query('UPDATE users SET cgpa = ?, result_pdf = ? WHERE id = ?', [cgpa, pdfPath, userId]);
                } else {
                    await db.query('UPDATE users SET cgpa = ? WHERE id = ?', [cgpa, userId]);
                }
            }
        }
        res.json({ success: true, message: "Application Submitted Successfully!" });
    } catch (error) {
        console.error("Apply Error:", error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// 8. STUDENT STATUS CHECK (Used for Dashboard)
app.get('/api/student/status/:userId', async (req, res) => {
    try {
        const userId = req.params.userId;

        // Check if allocated
        const [alloc] = await db.query(
            'SELECT r.room_number FROM allocations a JOIN rooms r ON a.room_id = r.id WHERE a.user_id = ?',
            [userId]
        );

        if (alloc.length > 0) {
            return res.json({ status: 'approved', room: alloc[0].room_number });
        }

        // Check if pending
        const [user] = await db.query('SELECT group_id FROM users WHERE id = ?', [userId]);
        if (user.length > 0 && user[0].group_id) {
            const [app] = await db.query('SELECT status FROM applications WHERE group_id = ?', [user[0].group_id]);
            if (app.length > 0) {
                return res.json({ status: app[0].status, room: null });
            }
        }
        res.json({ status: 'none', room: null });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Server Error" });
    }
});


// ==========================================
// ADMIN ROUTES
// ==========================================

// A. ADMIN LOGIN
app.post('/api/admin/login', async (req, res) => {
    try {
        const { university_id, password } = req.body;
        const [users] = await db.query(
            'SELECT * FROM users WHERE university_id = ? AND password = ? AND role = "admin"', 
            [university_id, password]
        );
        if (users.length > 0) res.json({ success: true, user: users[0] });
        else res.status(401).json({ success: false, message: "Invalid Admin Credentials" });
    } catch (error) { res.status(500).json({ error: "Server Error" }); }
});

// B. GET PENDING APPLICATIONS
app.get('/api/admin/applications', async (req, res) => {
    try {
        const sql = `
            SELECT 
                apps.id AS app_id, 
                apps.group_id,
                apps.pref_room_1, 
                apps.pref_room_2,
                apps.pref_room_3, 
                apps.pref_room_4,
                g.group_code, 
                g.batch,
                (SELECT AVG(cgpa) FROM users WHERE group_id = g.id) as avg_cgpa,
                (SELECT COUNT(*) FROM users WHERE group_id = g.id) as member_count
            FROM applications apps
            JOIN \`groups\` g ON apps.group_id = g.id
            WHERE apps.status = 'pending'
        `;
        const [apps] = await db.query(sql);
        res.json(apps);
    } catch (error) { console.error(error); res.status(500).json({ error: "Server Error" }); }
});

// C. AUTO-ALLOCATION (Smart Logic: Variable Groups & 4 Preferences)
app.post('/api/admin/auto-allocate', async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        
        // 1. Fetch & Sort
        const sql = `
            SELECT 
                apps.id AS app_id, 
                apps.group_id,
                apps.pref_room_1, 
                apps.pref_room_2,
                apps.pref_room_3, 
                apps.pref_room_4,
                g.batch,
                (SELECT AVG(cgpa) FROM users WHERE group_id = g.id) as avg_cgpa,
                (SELECT COUNT(*) FROM users WHERE group_id = g.id) as member_count
            FROM applications apps
            JOIN \`groups\` g ON apps.group_id = g.id
            WHERE apps.status = 'pending'
        `;
        
        const [applications] = await connection.query(sql);

        // Sort: Seniors (Lower Batch) -> Merit (High CGPA)
        applications.sort((a, b) => {
            if (a.batch !== b.batch) return a.batch - b.batch;
            return b.avg_cgpa - a.avg_cgpa;
        });

        let allocatedCount = 0;

        // 2. Allocation Loop
        for (const app of applications) {
            let assignedRoom = null;
            let roomData = null;

            // HELPER: Check if room fits the group size
            const tryAllocate = async (roomNum) => {
                if (!roomNum) return null;
                const [rows] = await connection.query('SELECT id, capacity, current_occupancy FROM rooms WHERE room_number = ?', [roomNum]);
                if (rows.length > 0) {
                    const room = rows[0];
                    // FIT CHECK: Is there enough space for this specific group size?
                    if (room.capacity - room.current_occupancy >= app.member_count) {
                        return room;
                    }
                }
                return null;
            };

            // Logic: Check 1 -> 2 -> 3 -> 4
            roomData = await tryAllocate(app.pref_room_1);
            if (roomData) assignedRoom = app.pref_room_1;
            else {
                roomData = await tryAllocate(app.pref_room_2);
                if (roomData) assignedRoom = app.pref_room_2;
                else {
                    roomData = await tryAllocate(app.pref_room_3);
                    if (roomData) assignedRoom = app.pref_room_3;
                    else {
                        roomData = await tryAllocate(app.pref_room_4);
                        if (roomData) assignedRoom = app.pref_room_4;
                    }
                }
            }

            // Execute Allocation
            if (assignedRoom && roomData) {
                await connection.query('UPDATE rooms SET current_occupancy = current_occupancy + ? WHERE id = ?', [app.member_count, roomData.id]);
                await connection.query('UPDATE applications SET status = "approved" WHERE id = ?', [app.app_id]);
                
                const [members] = await connection.query('SELECT id FROM users WHERE group_id = ?', [app.group_id]);
                for (const member of members) {
                    await connection.query('INSERT INTO allocations (user_id, room_id) VALUES (?, ?)', [member.id, roomData.id]);
                }
                allocatedCount++;
            }
        }

        await connection.commit();
        res.json({ success: true, message: `Auto-Allocation Complete! Assigned rooms to ${allocatedCount} groups.` });

    } catch (error) {
        await connection.rollback();
        console.error(error);
        res.status(500).json({ success: false, message: error.message });
    } finally {
        connection.release();
    }
});

// D. UPDATE ROOM
app.post('/api/admin/update-room', async (req, res) => {
    try {
        const { room_number, status, occupancy } = req.body;
        await db.query('UPDATE rooms SET status = ?, current_occupancy = ? WHERE room_number = ?', [status, occupancy, room_number]);
        res.json({ success: true, message: "Room Updated" });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// E. ADD NEW ROOM (Admin Feature)
app.post('/api/admin/add-room', async (req, res) => {
    try {
        const { room_number, floor, capacity } = req.body;
        
        const [existing] = await db.query('SELECT * FROM rooms WHERE room_number = ?', [room_number]);
        if (existing.length > 0) return res.json({ success: false, message: "Room number already exists!" });

        await db.query(
            'INSERT INTO rooms (room_number, floor, capacity, current_occupancy, status) VALUES (?, ?, ?, 0, "available")',
            [room_number, floor, capacity]
        );
        res.json({ success: true, message: "Room Added Successfully!" });
    } catch (error) { res.status(500).json({ success: false, message: "Server Error" }); }
});

const PORT = 5000;
app.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));