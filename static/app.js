const apiUrlInput = document.getElementById("api-url");
const popupContainer = document.getElementById("popup-container");

function getBaseUrl() {
  return apiUrlInput.value.trim().replace(/\/+$/, "");
}

// Compute grade locally for /filter results (since /filter doesn't use student_response)
function calculateGrade(marks) {
  if (marks >= 90) return "A+";
  if (marks >= 80) return "A";
  if (marks >= 75) return "B";
  if (marks >= 50) return "C";
  if (marks >= 35) return "D";
  return "F";
}

// Pop-up Notification Helper
function showPopup(title, message, type = "success") {
  const popup = document.createElement("div");
  popup.className = `popup ${type}`;
  popup.innerHTML = `
    <div class="popup-body">
      <h4>${title}</h4>
      <p>${message}</p>
    </div>
    <button class="popup-close" aria-label="Close">&times;</button>
  `;

  popup.querySelector(".popup-close").addEventListener("click", () => popup.remove());
  popupContainer.appendChild(popup);

  setTimeout(() => {
    if (popup.isConnected) popup.remove();
  }, 5000);
}

// Parse FastAPI Error Messages (handles both string detail and Pydantic validation arrays)
function extractErrorMessage(data, fallbackStatus) {
  if (!data) return `Request failed (${fallbackStatus})`;
  if (typeof data.detail === "string") return data.detail;
  if (Array.isArray(data.detail)) {
    return data.detail
      .map((err) => {
        const field = err.loc ? err.loc[err.loc.length - 1] : "field";
        return `${field}: ${err.msg}`;
      })
      .join(" | ");
  }
  return `Request failed (${fallbackStatus})`;
}

// Unified Fetch Wrapper
async function apiRequest(endpoint, options = {}) {
  const url = `${getBaseUrl()}${endpoint}`;
  try {
    const response = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(extractErrorMessage(data, response.status));
    }
    return data;
  } catch (err) {
    if (err.name === "TypeError") {
      throw new Error("Cannot reach the server. Make sure FastAPI is running and the URL is correct.");
    }
    throw err;
  }
}

// Tab Switching
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// 1. ADD STUDENT (POST /create_student)
document.getElementById("form-add").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    id: document.getElementById("add-id").value.trim(),
    name: document.getElementById("add-name").value.trim(),
    age: Number(document.getElementById("add-age").value),
    course: document.getElementById("add-course").value.trim(),
    marks: Number(document.getElementById("add-marks").value),
    email: document.getElementById("add-email").value.trim(),
  };

  try {
    const created = await apiRequest("/create_student", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showPopup(
      "Student Created",
      `${created.name} (${created.id}) added with Grade ${created.grade}.`,
      "success"
    );
    e.target.reset();
    loadTopThree();
  } catch (err) {
    showPopup("Create Failed", err.message, "error");
  }
});

// 2. GET STUDENT (GET /student/{student_id})
document.getElementById("form-get").addEventListener("submit", async (e) => {
  e.preventDefault();
  const studentId = document.getElementById("get-id").value.trim();
  const resultBox = document.getElementById("get-result");

  try {
    const student = await apiRequest(`/student/${encodeURIComponent(studentId)}`);
    resultBox.classList.remove("hidden");
    resultBox.innerHTML = `
      <h3>${student.name} <span style="color:#64748b;font-weight:400;">(${student.id})</span></h3>
      <div class="detail-grid">
        <div class="detail-item"><span>Age</span><strong>${student.age}</strong></div>
        <div class="detail-item"><span>Course</span><strong>${student.course}</strong></div>
        <div class="detail-item"><span>Marks</span><strong>${student.marks}</strong></div>
        <div class="detail-item"><span>Grade</span><strong>${student.grade}</strong></div>
        <div class="detail-item"><span>Email</span><strong>${student.email}</strong></div>
      </div>
    `;
    showPopup("Student Found", `Loaded record for ${student.name}.`, "success");
  } catch (err) {
    resultBox.classList.add("hidden");
    showPopup("Fetch Failed", err.message, "error");
  }
});

// Helper: Load Existing Student into Edit Form
document.getElementById("btn-load-edit").addEventListener("click", async () => {
  const studentId = document.getElementById("edit-id").value.trim();
  if (!studentId) {
    showPopup("Missing ID", "Enter a Student ID first to load its data.", "warning");
    return;
  }
  try {
    const student = await apiRequest(`/student/${encodeURIComponent(studentId)}`);
    document.getElementById("edit-name").value = student.name;
    document.getElementById("edit-age").value = student.age;
    document.getElementById("edit-course").value = student.course;
    document.getElementById("edit-marks").value = student.marks;
    document.getElementById("edit-email").value = student.email;
    showPopup("Loaded for Edit", `Loaded current details for ${student.id}.`, "success");
  } catch (err) {
    showPopup("Load Failed", err.message, "error");
  }
});

// 3. EDIT STUDENT (PUT /update_student/{student_id})
document.getElementById("form-edit").addEventListener("submit", async (e) => {
  e.preventDefault();
  const studentId = document.getElementById("edit-id").value.trim();

  // Only include fields that the user actually filled in
  const payload = {};
  const name = document.getElementById("edit-name").value.trim();
  const age = document.getElementById("edit-age").value;
  const course = document.getElementById("edit-course").value.trim();
  const marks = document.getElementById("edit-marks").value;
  const email = document.getElementById("edit-email").value.trim();

  if (name) payload.name = name;
  if (age) payload.age = Number(age);
  if (course) payload.course = course;
  if (marks) payload.marks = Number(marks);
  if (email) payload.email = email;

  if (Object.keys(payload).length === 0) {
    showPopup("Nothing to Update", "Fill in at least one field to update.", "warning");
    return;
  }

  try {
    const updated = await apiRequest(`/update_student/${encodeURIComponent(studentId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    showPopup(
      "Student Updated",
      `${updated.name} (${updated.id}) updated successfully. Grade: ${updated.grade}.`,
      "success"
    );
    loadTopThree();
  } catch (err) {
    showPopup("Update Failed", err.message, "error");
  }
});

// 4. DELETE STUDENT (DELETE /delete_student/{student_id})
document.getElementById("form-delete").addEventListener("submit", async (e) => {
  e.preventDefault();
  const studentId = document.getElementById("delete-id").value.trim();

  if (!confirm(`Are you sure you want to delete student '${studentId}'?`)) {
    return;
  }

  try {
    const res = await apiRequest(`/delete_student/${encodeURIComponent(studentId)}`, {
      method: "DELETE",
    });
    showPopup("Student Deleted", res.message || `Deleted ${studentId}.`, "success");
    e.target.reset();
    loadTopThree();
  } catch (err) {
    showPopup("Delete Failed", err.message, "error");
  }
});

// 5. TOP 3 RECORDS (GET /filter?sort_by=marks&order=desc&page=1&limit=3)
async function loadTopThree() {
  const grid = document.getElementById("top-records-grid");
  grid.innerHTML = `<p class="empty-state">Loading top 3 students...</p>`;

  try {
    const data = await apiRequest("/filter?sort_by=marks&order=desc&page=1&limit=3");
    const students = data.students || [];

    if (students.length === 0) {
      grid.innerHTML = `<p class="empty-state">No student records found yet. Add one above!</p>`;
      return;
    }

    const medals = ["🥇 #1", "🥈 #2", "🥉 #3"];
    grid.innerHTML = students
      .map(
        (s, index) => `
        <article class="rank-card">
          <span class="rank-badge">${medals[index] || `#${index + 1}`}</span>
          <h3>${s.name}</h3>
          <div class="rank-meta">ID: <strong>${s.id}</strong> &bull; Course: ${s.course}</div>
          <div class="rank-meta">Age: ${s.age} &bull; ${s.email}</div>
          <div class="rank-stats">
            <span>Marks: ${s.marks}/99</span>
            <span>Grade: ${s.grade ?? calculateGrade(s.marks)}</span>
          </div>
        </article>
      `
      )
      .join("");
  } catch (err) {
    grid.innerHTML = `<p class="empty-state">Could not load top records: ${err.message}</p>`;
  }
}

document.getElementById("btn-refresh-top").addEventListener("click", loadTopThree);

// Initial load
loadTopThree();