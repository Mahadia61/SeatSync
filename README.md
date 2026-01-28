# 🏛️ SeatSync - Automated Hall Room Allocation System

**SeatSync** is a full-stack web application designed to automate the residential hall room allocation process for universities. It replaces manual, paper-based systems with a transparent, merit-based digital solution.

The system allows students to form groups, select room preferences, and receive allocations based on a **Seniority & Merit Algorithm** (Batch + CGPA).

---

## 🚀 Key Features

### 🎓 For Students
* **Dynamic Group Formation:** Create groups of 1, 2, 3 or 4 members.
* **Real-time Availability:** View room capacity and status before applying.
* **Smart Application:** Submit up to **4 Room Preferences**.
* **Live Dashboard:** Track application status (Pending → Allocated).

### 🛡️ For Admin (Provost)
* **Room Management:** Add new rooms, set floors, and manage capacity.
* **Auto-Allocation Engine:** Run the sorting algorithm with one click.
* **Conflict Resolution:** Automatically handles overbooking and capacity limits.

---

## 🛠️ Tech Stack

* **Frontend:** HTML5, CSS3 (Custom), JavaScript (Vanilla)
* **Backend:** Node.js, Express.js
* **Database:** MySQL
* **Version Control:** Git & GitHub

---

## ⚙️ The Allocation Algorithm

The system uses a custom **Weighted Sorting Logic** to ensure fairness:

1.  **Grouping:** Students apply as a single unit (Group).
2.  **Sorting:** Groups are ranked by:
    * **Primary:** Batch Seniority (Older batches get priority).
    * **Secondary:** Average Group CGPA (Higher merit gets priority).
3.  **Allocation:** The system iterates through the ranked list:
    * Checks **Preference 1**. If full → Checks **Preference 2**, and so on.
    * If a room is assigned, database concurrency locks prevent double-booking.

---

## 💻 Installation & Setup

Follow these steps to run the project locally:

### 1. Clone the Repository
```bash
git clone [https://github.com/Mahadia61/SeatSync.git](https://github.com/Mahadia61/SeatSync.git)
cd SeatSync