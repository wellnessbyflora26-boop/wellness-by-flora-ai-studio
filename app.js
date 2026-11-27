const $ = (id) => document.getElementById(id);
let mode = "text";
let activeRequest = null;
let pollTimer = null;

function showApp() { $("login").classList.add("hidden"); $("app").classList.remove("hidden"); }
function showLogin() { $("app").classList.add("hidden"); $("login").classList.remove("hidden"); }
async function api(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

async function checkSession() {
  try { await api("/api/config"); showApp(); } catch { showLogin(); }
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault(); $("loginError").textContent = "";
  try { await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) }); $("password").value = ""; showApp(); }
  catch (error) { $("loginError").textContent = error.message; }
});

$("logout").addEventListener("click", async () => { try { await api("/api/logout", { method: "POST", body: "{}" }); } finally { showLogin(); } });

document.querySelectorAll(".mode").forEach((button) => button.addEventListener("click", () => {
  mode = button.dataset.mode;
  document.querySelectorAll(".mode").forEach((b) => b.classList.toggle("active", b === button));
  $("imageFields").classList.toggle("hidden", mode !== "image");
}));

$("prompt").addEventListener("input", () => { $("charCount").textContent = `${$("prompt").value.length} / 1800`; });

function updateCostEstimate() {
  const rates = { "480P": 0.025, "768P": 0.04, "1080P": 0.08 };
  const resolution = $("resolution")?.value || "768P";
  const seconds = Number($("duration")?.value || 5);
  const amount = (rates[resolution] || rates["768P"]) * seconds;
  if ($("costEstimate")) $("costEstimate").textContent = `Estimated generation cost: $${amount.toFixed(3)} for ${seconds} seconds at ${resolution}. Provider prices can change; check your fal.ai balance before generating.`;
}
$("duration").addEventListener("change", updateCostEstimate);
$("resolution").addEventListener("change", updateCostEstimate);
updateCostEstimate();

$("samplePrompt").addEventListener("click", () => {
  $("prompt").value = "Create a polished, realistic health-awareness video for Wellness by Flora. A friendly female health educator in a modern clinic explains that high blood pressure often has no obvious symptoms. Show a close-up of a correctly used blood pressure monitor, simple animated arteries, and a person speaking with a healthcare professional. Use calm, clear narration, readable captions, purple and green brand accents, respectful medical visuals, and a reassuring educational tone. Do not claim that a food or supplement cures hypertension.";
  $("charCount").textContent = `${$("prompt").value.length} / 1800`;
});

function setProgress(title, status, message, width) {
  $("progressPanel").classList.remove("hidden"); $("progressTitle").textContent = title; $("progressStatus").textContent = status; $("progressMessage").textContent = message; $("progressBar").style.width = `${width}%`;
}

async function poll(modeForJob, requestId) {
  try {
    const status = await api(`/api/status?requestId=${encodeURIComponent(requestId)}&mode=${modeForJob}`);
    const state = String(status.status || status.state || "IN_PROGRESS").toUpperCase();
    if (state === "COMPLETED") {
      const result = await api(`/api/result?requestId=${encodeURIComponent(requestId)}&mode=${modeForJob}`);
      const videoUrl = result.video?.url || result.data?.video?.url || result.video_url || result.output?.video?.url;
      if (!videoUrl) throw new Error("The provider marked the job complete, but no video URL was found in its response. Contact support with request ID: " + requestId);
      setProgress("Your video is ready", "Completed", "Preview your video below. You can save it to your phone.", 100);
      $("videoResult").classList.remove("hidden");
      $("videoResult").innerHTML = `<video controls playsinline src="${videoUrl}"></video><a class="download" href="${videoUrl}" target="_blank" rel="noopener">Open / download video ↗</a>`;
      $("generateBtn").disabled = false; $("generateBtn").textContent = "Generate another video"; return;
    }
    if (["FAILED", "ERROR", "CANCELLED"].includes(state)) throw new Error(status.error || "The video provider could not complete this generation.");
    setProgress("Generating your video", state === "IN_PROGRESS" ? "Rendering" : "Queued", "The cloud model is processing your request. This can take several minutes.", state === "IN_PROGRESS" ? 65 : 30);
    pollTimer = setTimeout(() => poll(modeForJob, requestId), 5000);
  } catch (error) {
    setProgress("Generation needs attention", "Stopped", error.message, 100);
    $("generationError").textContent = error.message; $("generateBtn").disabled = false;
  }
}

$("generateForm").addEventListener("submit", async (event) => {
  event.preventDefault(); $("generationError").textContent = ""; $("videoResult").classList.add("hidden");
  const prompt = $("prompt").value.trim();
  if (prompt.length < 8) { $("generationError").textContent = "Please enter a more detailed prompt."; return; }
  if (mode === "image" && !$("imageFile").files[0]) { $("generationError").textContent = "Choose a photo from your phone to animate."; return; }
  if (!confirm("This request uses paid cloud video credits. Continue only if you have checked your provider balance and model price.")) return;
  const button = $("generateBtn"); button.disabled = true; button.textContent = "Submitting…";
  setProgress("Submitting your request", "Starting", "Connecting securely to the cloud video model.", 15);
  try {
    let imageDataUrl = "";
    if (mode === "image") {
      const file = $("imageFile").files[0];
      if (!file || file.size > 5 * 1024 * 1024) throw new Error("Choose a JPG, PNG or WebP image no larger than 5 MB.");
      imageDataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error("Could not read that photo.")); reader.readAsDataURL(file); });
    }
    const response = await api("/api/generate", { method: "POST", body: JSON.stringify({ mode, prompt, imageDataUrl, seconds: Number($("duration").value), aspectRatio: $("format").value, resolution: $("resolution").value, projectType: $("projectType")?.value || "health" }) });
    const requestId = response.request_id || response.requestId;
    if (!requestId) throw new Error("The provider did not return a request ID. Check the selected model configuration.");
    activeRequest = { mode, requestId };
    setProgress("Your video is in the queue", "Queued", `Request ID: ${requestId}`, 25);
    button.textContent = "Generating…";
    poll(mode, requestId);
  } catch (error) {
    $("generationError").textContent = error.message; setProgress("Could not start generation", "Error", error.message, 100); button.disabled = false; button.textContent = "Try again";
  }
});

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
checkSession();


