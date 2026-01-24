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

// 3. GET ROOMS (Updated for Exact Match Logic)
app.get('/api/rooms', async (req, res) => {
    try {
        const { vacancy } = req.query; // Group size passed from frontend
        let sql = 'SELECT * FROM rooms';
        let params = [];

        if (vacancy) {
            // Logic: Room Capacity minus Occupancy must EQUAL Group Size
            sql += ' WHERE (capacity - current_occupancy) = ? AND status = "available"';
            params.push(vacancy);
        }

        const [rooms] = await db.query(sql, params);
        res.json(rooms);
    } catch (error) { 
        res.status(500).json({ error: error.message }); 
    }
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

// 7. APPLY (Updated for Group Size & Document Verification)
app.post('/api/apply', upload.any(), async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { group_id, pref_1, pref_2, pref_3, pref_4 } = req.body;
        const files = req.files || [];

        // 1. Get Group Members to calculate Size, Avg CGPA, and Batch Score
        const [members] = await connection.query(
            'SELECT id, batch FROM users WHERE group_id = ?', 
            [group_id]
        );
        const groupSize = members.length;

        if (groupSize === 0) throw new Error("Group is empty!");

        // 2. Process Member Data (CGPA & PDFs)
        let totalCgpa = 0;
        for (const member of members) {
            const cgpaValue = req.body[`member_${member.id}_cgpa`];
            const file = files.find(f => f.fieldname === `member_${member.id}_pdf`);
            
            // STRICT RULE: Mandatory PDF check
            if (!file) {
                throw new Error(`Missing mandatory result document for student ID: ${member.id}`);
            }

            totalCgpa += parseFloat(cgpaValue);

            await connection.query(
                'UPDATE users SET cgpa = ?, result_pdf = ? WHERE id = ?', 
                [cgpaValue, file.path, member.id]
            );
        }

        const avgCgpa = totalCgpa / groupSize;

        // 3. Insert Application with calculated metrics
        await connection.query(
            `INSERT INTO applications 
            (group_id, pref_room_1, pref_room_2, pref_room_3, pref_room_4, group_size, avg_cgpa, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`, 
            [group_id, pref_1, pref_2, pref_3, pref_4, groupSize, avgCgpa]
        );

        // 4. Lock Group
        await connection.query('UPDATE `groups` SET is_locked = TRUE WHERE id = ?', [group_id]);

        await connection.commit();
        res.json({ success: true, message: "Application and documents verified and submitted!" });

    } catch (error) {
        await connection.rollback();
        console.error("Apply Error:", error);
        res.status(400).json({ success: false, message: error.message });
    } finally {
        connection.release();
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

// C. AUTO-ALLOCATION (Isolated Pools + Exact Match + Point System)
app.post('/api/admin/auto-allocate', async (req, res) => {
    const connection = await db.getConnection(); // Get connection for transaction
    try {
        await connection.beginTransaction(); // Prevent race conditions

        // 1. Process by Isolated Pools: 4-member groups first, then 3, 2, 1
        const groupSizes = [4, 3, 2, 1];

        for (let size of groupSizes) {
            // 2. Fetch Pending Applications for this specific size with merit ranking
            const [apps] = await connection.query(`
                SELECT a.*, 
                AVG(CASE 
                    WHEN u.batch = '2020' THEN 5 
                    WHEN u.batch = '2021' THEN 4 
                    WHEN u.batch = '2022' THEN 3 
                    WHEN u.batch = '2023' THEN 2 
                    WHEN u.batch = '2024' THEN 1 
                    ELSE 0 END) as batch_score,
                AVG(u.cgpa) as avg_merit
                FROM applications a
                JOIN users u ON a.group_id = u.group_id
                WHERE a.status = 'pending' AND a.group_size = ?
                GROUP BY a.id
                ORDER BY batch_score DESC, avg_merit DESC, a.application_date ASC
            `, [size]);

            for (let app of apps) {
                const preferences = [app.pref_room_1, app.pref_room_2, app.pref_room_3, app.pref_room_4];
                let isAllocated = false;

                // 3. Try to match with Preferred Rooms
                for (let roomNum of preferences) {
                    if (!roomNum) continue;

                    // STRICT RULE: Room must have EXACT vacancy for group size
                    const [rooms] = await connection.query(
                        'SELECT * FROM rooms WHERE room_number = ? AND (capacity - current_occupancy) = ? AND status = "available" FOR UPDATE', 
                        [roomNum, size]
                    );

                    if (rooms.length > 0) {
                        await allocateGroup(connection, app.group_id, rooms[0].id, app.id);
                        isAllocated = true;
                        break;
                    }
                }

                // 4. If no preferences available, search for ANY available exact-match room
                if (!isAllocated) {
                    const [anyRoom] = await connection.query(
                        'SELECT * FROM rooms WHERE (capacity - current_occupancy) = ? AND status = "available" LIMIT 1 FOR UPDATE',
                        [size]
                    );

                    if (anyRoom.length > 0) {
                        await allocateGroup(connection, app.group_id, anyRoom[0].id, app.id);
                    } else {
                        // Mark as rejected if no eligible rooms left in the hall
                        await connection.query('UPDATE applications SET status = "rejected" WHERE id = ?', [app.id]);
                    }
                }
            }
        }

        await connection.commit();
        res.json({ success: true, message: "Smart allocation completed successfully." });
    } catch (err) {
        await connection.rollback();
        console.error("Allocation Error:", err);
        res.status(500).json({ success: false, message: "Transaction failed." });
    } finally {
        connection.release();
    }
});

// Helper function to handle DB updates for allocation
async function allocateGroup(conn, groupId, roomId, appId) {
    const [members] = await conn.query('SELECT id FROM users WHERE group_id = ?', [groupId]);
    for (let m of members) {
        await conn.query('INSERT INTO allocations (user_id, room_id) VALUES (?, ?)', [m.id, roomId]);
        await conn.query('UPDATE rooms SET current_occupancy = current_occupancy + 1 WHERE id = ?', [roomId]);
    }
    await conn.query('UPDATE applications SET status = "approved" WHERE id = ?', [appId]);
}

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
// GET GROUP DOCUMENTS FOR VERIFICATION
app.get('/api/admin/group-docs/:groupId', async (req, res) => {
    try {
        const [docs] = await db.query(
            'SELECT full_name, university_id, cgpa, result_pdf FROM users WHERE group_id = ?', 
            [req.params.groupId]
        );
        res.json(docs);
    } catch (error) {
        res.status(500).json({ error: "Could not fetch documents" });
    }
});

const PORT = 5000;
app.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));