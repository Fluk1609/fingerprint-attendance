
import { Link } from "react-router-dom";
import { useAdminAuth } from "../auth/AdminAuthProvider";

const features = [
  {
    to: "/checkin",
    icon: "👆",
    title: "Fingerprint Check-in",
    description: "บันทึกเวลาเข้าเรียนด้วยการสแกนลายนิ้วมือ",
    access: "public",
  },
  {
    to: "/student-verification",
    icon: "🔎",
    title: "Student Verification",
    description: "สแกนลายนิ้วมือเพื่อตรวจสอบข้อมูลนักศึกษาและรายวิชาที่ลงทะเบียน",
    access: "public",
  },
  {
    to: "/users",
    icon: "👥",
    title: "User Management",
    description: "เพิ่ม แก้ไข และจัดการข้อมูลผู้ใช้งาน",
    access: "auth",
  },
  {
    to: "/sections",
    icon: "🏷️",
    title: "Group Management",
    description: "จัดการกลุ่มเรียนและสมาชิกในแต่ละกลุ่ม",
    access: "auth",
  },
  {
    to: "/subjects",
    icon: "📚",
    title: "Subject Management",
    description: "จัดการรายวิชาและกำหนดการเรียน",
    access: "auth",
  },
  {
    to: "/reports",
    icon: "📊",
    title: "Attendance Reports",
    description: "ตรวจสอบและดูรายงานประวัติการเข้าเรียน",
    access: "auth",
  },
  {
    to: "/semesters",
    icon: "🗓️",
    title: "Semester Management",
    description: "จัดการภาคเรียนและช่วงเวลาการศึกษา",
    access: "admin",
  },
  {
    to: "/teachers",
    icon: "👨‍🏫",
    title: "Teacher Management",
    description: "จัดการบัญชีอาจารย์ผู้สอน",
    access: "admin",
  },
];

function Home() {
  const { admin, teacher } = useAdminAuth();

  const isLoggedIn = Boolean(admin || teacher);
  const isAdmin = Boolean(admin);

  const visibleFeatures = features.filter((feature) => {
    if (feature.access === "public") return true;
    if (feature.access === "auth") return isLoggedIn;
    if (feature.access === "admin") return isAdmin;
    return false;
  });

  return (
    <div className="home-page">
      <section className="home-hero">
        <div className="home-hero-content">
          <span className="home-eyebrow">
            ● SMART ATTENDANCE SYSTEM
          </span>

          <h1>
            Fingerprint<br />
            Attendance System
          </h1>

          <p>
            ระบบเช็คชื่อเข้าเรียนด้วยลายนิ้วมือ ช่วยให้การบันทึกเวลาเข้าเรียน
            เป็นเรื่องง่าย สะดวก และตรวจสอบข้อมูลได้จากที่เดียว
          </p>

          <div className="home-hero-actions">
            <Link to="/checkin" className="home-btn-primary">
              เริ่มเช็คชื่อ <span aria-hidden="true">→</span>
            </Link>

            {isLoggedIn && (
              <Link to="/reports" className="home-btn-secondary">
                ดูรายงาน
              </Link>
            )}
          </div>
        </div>

        <div className="home-hero-art" aria-hidden="true">
          <div className="home-fingerprint-orbit">
            <img src="/images/fingerscan-icon-512.png" alt="" />
          </div>
        </div>
      </section>

      <div className="home-section-heading">
        <div>
          <h2>จัดการระบบ</h2>
          <p>เลือกเมนูที่ต้องการใช้งาน</p>
        </div>
      </div>

      <section className="home-feature-grid">
        {visibleFeatures.map((feature) => (
          <Link
            className="home-feature-card"
            to={feature.to}
            key={feature.to}
          >
            <span className="home-feature-icon" aria-hidden="true">
              {feature.icon}
            </span>

            <span>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </span>

            <span className="home-feature-arrow" aria-hidden="true">
              ›
            </span>
          </Link>
        ))}
      </section>

      <p className="home-footer-note">
        Fingerprint Attendance System · Smart, Simple, Secure
      </p>
    </div>
  );
}

export default Home;
