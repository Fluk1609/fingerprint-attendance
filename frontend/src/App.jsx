import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAdminAuth } from "./auth/AdminAuthProvider";

import MainLayout from "./layouts/MainLayout";
import Home from "./pages/Home";
import CheckIn from "./pages/CheckIn";
import StudentVerification from "./pages/StudentVerification";
import Users from "./pages/Users";
import Sections from "./pages/Sections";
import Subjects from "./pages/Subjects";
import SubjectStudents from "./pages/SubjectStudents";
import Reports from "./pages/Reports";
import Semesters from "./pages/Semesters";
import MyAttendance from "./pages/MyAttendance";
import Teachers from "./pages/Teachers";

function RequireAuth({ children, adminOnly = false }) {
  const { admin, teacher, checking } = useAdminAuth();

  // Do not redirect until the server has finished restoring the session.
  if (checking) {
    return (
      <div style={{ padding: 32, textAlign: "center", color: "#64748b" }}>
        กำลังตรวจสอบสิทธิ์...
      </div>
    );
  }

  const isLoggedIn = Boolean(admin || teacher);
  const isAdmin = Boolean(admin);

  if (!isLoggedIn) return <Navigate to="/" replace />;
  if (adminOnly && !isAdmin) return <Navigate to="/" replace />;

  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<MainLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/checkin" element={<CheckIn />} />
          <Route path="/student-verification" element={<StudentVerification />} />
          <Route path="/users" element={<RequireAuth><Users /></RequireAuth>} />
          <Route path="/sections" element={<RequireAuth><Sections /></RequireAuth>} />
          <Route path="/subjects" element={<RequireAuth><Subjects /></RequireAuth>} />
          <Route path="/subjects/:subjectId/students" element={<RequireAuth adminOnly><SubjectStudents /></RequireAuth>} />
          <Route path="/reports" element={<RequireAuth><Reports /></RequireAuth>} />
          <Route path="/semesters" element={<RequireAuth><Semesters /></RequireAuth>} />
          <Route path="/teachers" element={<RequireAuth adminOnly><Teachers /></RequireAuth>} />
          <Route path="/student-profile" element={<RequireAuth><MyAttendance /></RequireAuth>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
