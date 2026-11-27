const corsHeaders = {
  "Access-Control-Allow-Origin": "same-origin",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin",
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders, ...extra },
  });
}

function b64url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

async function validSession(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(/(?:^|; )wbf_session=([^;]+)/);
  if (!match || !env.SESSION_SECRET) return false;
  const [expiry, signature] = decodeURIComponent(match[1]).split(".");
  if (!expiry || !signature || Number(expiry) < Math.floor(Date.now() / 1000)) return false;
  return (await sign(expiry, env.SESSION_SECRET)) === signature;
}

function cookieHeader(value, maxAge) {
  return `wbf_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

async function falRequest(url, env, init = {}) {
  if (!env.FAL_KEY) return json({ error: "Video generation is not connected yet. Add your FAL_KEY secret in the hosting dashboard." }, 503);
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Key ${env.FAL_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const body = await response.text();
  return new Response(body, { status: response.status, headers: { "Content-Type": response.headers.get("Content-Type") || "application/json", ...corsHeaders } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    if (url.pathname === "/api/login" && request.method === "POST") {
      if (!env.APP_PASSWORD || !env.SESSION_SECRET) return json({ error: "App security is not configured. Set APP_PASSWORD and SESSION_SECRET secrets." }, 503);
      const body = await request.json().catch(() => ({}));
      if (typeof body.password !== "string" || body.password !== env.APP_PASSWORD) return json({ error: "Incorrect password." }, 401);
      const expiry = String(Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14);
      const token = `${expiry}.${await sign(expiry, env.SESSION_SECRET)}`;
      return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(token, 60 * 60 * 24 * 14) });
    }

    if (url.pathname === "/api/logout" && request.method === "POST") {
      return json({ ok: true }, 200, { "Set-Cookie": cookieHeader("; Max-Age=0", 0) });
    }

    if (url.pathname.startsWith("/api/")) {
      if (!(await validSession(request, env))) return json({ error: "Please sign in again." }, 401);

      if (url.pathname === "/api/config" && request.method === "GET") {
        return json({ maxSeconds: Number(env.MAX_VIDEO_SECONDS || 10), textModel: env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video", imageModel: env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video" });
      }

      if (url.pathname === "/api/generate" && request.method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || typeof body.prompt !== "string" || body.prompt.trim().length < 8) return json({ error: "Enter a more detailed video prompt." }, 400);
        const mode = body.mode === "image" ? "image" : "text";
        const seconds = Math.max(5, Math.min(Number(body.seconds) || 5, Number(env.MAX_VIDEO_SECONDS || 15)));
        if (![5, 10, 15].includes(seconds)) return json({ error: "Choose a 5, 10 or 15 second clip." }, 400);
        const model = mode === "image" ? (env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video") : (env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video");
        const input = { prompt: body.prompt.trim() };
        if (mode === "image") {
          if (typeof body.imageDataUrl !== "string" || !/^data:image\/(png|jpeg|webp);base64,/i.test(body.imageDataUrl)) return json({ error: "Choose a JPG, PNG or WebP image from your phone." }, 400);
          if (body.imageDataUrl.length > 7_000_000) return json({ error: "Image is too large. Choose an image under 5 MB." }, 413);
          input.image_url = body.imageDataUrl;
        }
        input.duration = seconds;
        const requestedResolution = String(body.resolution || env.VIDEO_RESOLUTION || "768P").toUpperCase();
        if (!["480P", "768P", "1080P"].includes(requestedResolution)) return json({ error: "Choose 480P, 768P or 1080P video quality." }, 400);
        input.resolution = requestedResolution;
        input.prompt_expansion_mode = "disabled";
        input.enable_safety_checker = true;
        if (mode === "text") input.aspect_ratio = ["9:16", "16:9", "1:1"].includes(body.aspectRatio) ? body.aspectRatio : "9:16";
        const result = await falRequest(`https://queue.fal.run/${model}`, env, { method: "POST", body: JSON.stringify(input) });
        return result;
      }

      if (url.pathname === "/api/status" && request.method === "GET") {
        const requestId = url.searchParams.get("requestId");
        const mode = url.searchParams.get("mode") === "image" ? "image" : "text";
        if (!requestId || !/^[a-zA-Z0-9-]+$/.test(requestId)) return json({ error: "Invalid request ID." }, 400);
        const model = mode === "image" ? (env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video") : (env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video");
        return falRequest(`https://queue.fal.run/${model}/requests/${requestId}/status`, env, { method: "GET", headers: {} });
      }

      if (url.pathname === "/api/result" && request.method === "GET") {
        const requestId = url.searchParams.get("requestId");
        const mode = url.searchParams.get("mode") === "image" ? "image" : "text";
        if (!requestId || !/^[a-zA-Z0-9-]+$/.test(requestId)) return json({ error: "Invalid request ID." }, 400);
        const model = mode === "image" ? (env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video") : (env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video");
        return falRequest(`https://queue.fal.run/${model}/requests/${requestId}`, env, { method: "GET", headers: {} });
      }

      return json({ error: "API route not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
