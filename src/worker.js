
const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders,
      ...extra,
    },
  });
}


async function falRequest(url, env, init = {}) {
  if (!env.FAL_KEY) {
    return json({ error: "Add your FAL_KEY secret in Cloudflare." }, 503);
  }
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Key ${env.FAL_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  return new Response(await response.text(), {
    status: response.status,
    headers: {
      "Content-Type": response.headers.get("Content-Type") || "application/json",
      ...corsHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }


    if (url.pathname.startsWith("/api/")) {

      if (url.pathname === "/api/config" && request.method === "GET") {
        return json({
          maxSeconds: Number(env.MAX_VIDEO_SECONDS || 15),
          textModel: env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video",
          imageModel: env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video",
        });
      }

      if (url.pathname === "/api/generate" && request.method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || typeof body.prompt !== "string" || body.prompt.trim().length < 8) {
          return json({ error: "Enter a more detailed video prompt." }, 400);
        }

        const mode = body.mode === "image" ? "image" : "text";
        const seconds = Math.max(5, Math.min(
          Number(body.seconds) || 5,
          Number(env.MAX_VIDEO_SECONDS || 15)
        ));
        if (![5, 10, 15].includes(seconds)) {
          return json({ error: "Choose a 5, 10 or 15 second clip." }, 400);
        }

        const model = mode === "image"
          ? (env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video")
          : (env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video");

        const input = { prompt: body.prompt.trim() };

        if (mode === "image") {
          if (typeof body.imageDataUrl !== "string" ||
              !/^data:image\/(png|jpeg|webp);base64,/i.test(body.imageDataUrl)) {
            return json({ error: "Choose a JPG, PNG or WebP image." }, 400);
          }
          if (body.imageDataUrl.length > 7000000) {
            return json({ error: "Choose an image under 5 MB." }, 413);
          }
          input.image_url = body.imageDataUrl;
        }

        input.duration = seconds;
        input.resolution = env.VIDEO_RESOLUTION || "480P";
        input.prompt_expansion_mode = "disabled";
        input.enable_safety_checker = true;

        if (mode === "text") {
          input.aspect_ratio = ["9:16", "16:9", "1:1"].includes(body.aspectRatio)
            ? body.aspectRatio : "9:16";
        }

        return falRequest(`https://queue.fal.run/${model}`, env, {
          method: "POST",
          body: JSON.stringify(input),
        });
      }

      if (url.pathname === "/api/status" || url.pathname === "/api/result") {
        const requestId = url.searchParams.get("requestId");
        const mode = url.searchParams.get("mode") === "image" ? "image" : "text";
        if (!requestId || !/^[a-zA-Z0-9-]+$/.test(requestId)) {
          return json({ error: "Invalid request ID." }, 400);
        }

        const model = mode === "image"
          ? (env.IMAGE_MODEL || "minimax/h3-max-turbo/image-to-video")
          : (env.TEXT_MODEL || "minimax/h3-max-turbo/text-to-video");

        const suffix = url.pathname === "/api/status"
          ? `/requests/${requestId}/status`
          : `/requests/${requestId}`;

        return falRequest(`https://queue.fal.run/${model}${suffix}`, env, {
          method: "GET",
        });
      }

      return json({ error: "API route not found." }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
