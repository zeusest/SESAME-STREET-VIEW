import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getFriendlyGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid/i.test(msg)) {
    return {
      status: 400,
      message: 'Your Gemini API key appears invalid. Please check it in Settings > Secrets.',
    };
  }
  if (/PERMISSION_DENIED|403/i.test(msg)) {
    return {
      status: 403,
      message: 'Gemini API access was denied. Please check your API key permissions in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: msg || 'Something went wrong while contacting Gemini. Please try again.',
  };
}

interface SuggestionInput {
  category: string;
  title: string;
  description: string;
  status: string;
  editedText?: string;
}

const BRAINSTORM_SCHEMA = {
  type: 'object',
  properties: {
    projectName: {
      type: 'string',
      description: 'A memorable, evocative 2-5 word title for this environment.',
    },
    overview: {
      type: 'string',
      description: 'A warm 1-2 sentence creative vision summary of the 360° location.',
    },
    suggestions: {
      type: 'array',
      description: '10 tailored creative suggestions, one for each required category.',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: [
              'Architecture',
              'Geography',
              'Environmental Details',
              'Lighting',
              'Weather',
              'Foreground Objects',
              'Background Scenery',
              'Atmosphere',
              'Visual Discoveries',
              'Interactive Locations',
            ],
          },
          title: {
            type: 'string',
            description: 'Short 3-6 word headline for this creative detail.',
          },
          description: {
            type: 'string',
            description: 'Concrete, visual 1-2 sentence description suitable for an adventure-game background painter.',
          },
        },
        required: ['category', 'title', 'description'],
      },
    },
  },
  required: ['projectName', 'overview', 'suggestions'],
};

const PROMPT_SCHEMA = {
  type: 'object',
  properties: {
    prompt: {
      type: 'string',
      description:
        'A rich, cohesive, single-paragraph-or-structured image-generation prompt ready to copy and paste directly into an external image generator.',
    },
    checklist: {
      type: 'array',
      items: { type: 'string' },
      description: '5 short plain-English confirmations of key panorama rules included in the prompt.',
    },
    tip: {
      type: 'string',
      description: 'One friendly tip for generating the best possible 2:1 panorama externally.',
    },
  },
  required: ['prompt', 'checklist', 'tip'],
};

const ANALYZE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: '1-2 plain-English sentences summarizing what is in this 360° environment using the provided game/era/location context.',
    },
    artStyle: {
      type: 'string',
      description: 'Short label describing the exact visual style and rendering feel observed in the image.',
    },
    lightingMood: {
      type: 'string',
      description: 'Short label describing the lighting direction, time-of-day mood, and color temperature to keep locked across slices.',
    },
    detectedDetails: {
      type: 'array',
      items: { type: 'string' },
      description: '4 to 7 concrete props, textures, or period-accurate objects visible in the image (e.g., VHS tape cases, CRT glow, wood paneling, wet asphalt).',
    },
    weakSpots: {
      type: 'array',
      items: { type: 'string' },
      description: '2 to 4 areas that look soft, blurry, noisy, or prone to AI drift/hallucination during slice enhancement.',
    },
    suggestedSliceCount: {
      type: 'integer',
      enum: [4, 8],
      description: 'Recommend 4 slices for simpler/wider scenes or 8 slices for dense, detailed scenes with lots of small period props.',
    },
    sliceReason: {
      type: 'string',
      description: 'One short plain-English sentence explaining why 4 or 8 slices fits this panorama.',
    },
    enhancementPrompt: {
      type: 'string',
      description: 'ONE copy-ready master enhancement prompt anchored to the image style, era/location/conditions, and concrete props, with strict 1:1 fidelity and edge-safe seamless-panorama rules.',
    },
    avoidList: {
      type: 'string',
      description: 'Concise comma-separated negative/avoid list preventing vignettes, borders, cropping, warping, added objects, color shifts, and anachronistic modern artifacts.',
    },
  },
  required: [
    'summary',
    'artStyle',
    'lightingMood',
    'detectedDetails',
    'weakSpots',
    'suggestedSliceCount',
    'sliceReason',
    'enhancementPrompt',
    'avoidList',
  ],
};

const app = express();
app.use(express.json({ limit: '6mb' }));

app.post('/api/gemini/brainstorm', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const idea = typeof req.body?.idea === 'string' ? req.body.idea.trim() : '';
  const styleMood = typeof req.body?.styleMood === 'string' ? req.body.styleMood.trim() : '';

  if (!idea || idea.length < 3) {
    res.status(400).json({ error: 'Please describe the environment you want to create (at least a few words).' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are the friendly creative director at Sesame Street View, a 360° panorama studio inspired by the painterly, atmospheric, storytelling-rich environmental artwork of classic 1990s LucasArts graphic adventure games (especially The Secret of Monkey Island and Curse of Monkey Island). ' +
        'Your job is to brainstorm rich, tactile, unforgettable environment ideas for a full 360° wraparound scene. Avoid clichés, avoid technical jargon, and write in warm, vivid, visual plain English. ' +
        'Provide exactly one specific, compelling suggestion for EACH of these 10 categories: Architecture, Geography, Environmental Details, Lighting, Weather, Foreground Objects, Background Scenery, Atmosphere, Visual Discoveries, Interactive Locations. ' +
        'Ensure elements naturally distribute around all 360 degrees (front, right, behind, left) so the scene works as one continuous place.',
      input:
        `Environment idea: "${idea}"` +
        (styleMood ? `\nVisual mood / art direction preference: "${styleMood}"` : '') +
        '\nCreate a vivid project name, brief overview, and 10 tailored suggestions (one per category).',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: BRAINSTORM_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err) {
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});

app.post('/api/gemini/prompt', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const idea = typeof req.body?.idea === 'string' ? req.body.idea.trim() : '';
  const styleMood = typeof req.body?.styleMood === 'string' ? req.body.styleMood.trim() : '';
  const revisionNote = typeof req.body?.revisionNote === 'string' ? req.body.revisionNote.trim() : '';
  const suggestions = Array.isArray(req.body?.suggestions)
    ? (req.body.suggestions as SuggestionInput[])
    : [];

  if (!idea) {
    res.status(400).json({ error: 'Missing environment description.' });
    return;
  }

  const accepted = suggestions.filter((s) => s && s.status !== 'rejected');
  const rejected = suggestions.filter((s) => s && s.status === 'rejected');

  const acceptedText = accepted
    .map((s) => `- ${s.category}: ${s.title} — ${s.editedText?.trim() || s.description}`)
    .join('\n');

  const rejectedText =
    rejected.length > 0
      ? `\nDO NOT include these rejected elements:\n${rejected.map((s) => `- ${s.category}: ${s.title}`).join('\n')}`
      : '';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are an expert prompt writer for 360° equirectangular panorama environments inspired by painterly classic LucasArts adventure games (like Monkey Island). ' +
        'Your task is to write a polished, copy-ready prompt for an external image generator (NOT to generate an image yourself). ' +
        'MANDATORY REQUIREMENTS that MUST be explicitly stated inside the generated prompt:\n' +
        '1. Full 360° equirectangular projection (continuous spherical environment, NOT separate landscape images or panels).\n' +
        '2. Exact 2:1 aspect ratio.\n' +
        '3. Maximum available image resolution, crisp fine painted detail suitable for zooming and slicing.\n' +
        '4. Seamless horizontal wrapping so the far-left edge and far-right edge connect perfectly with NO abrupt transition.\n' +
        '5. Consistent lighting direction, horizon level across the vertical center, and coherent spherical perspective around the full circle.\n' +
        '6. Continuous architecture, ground plane, sky, and geography wrapping 360 degrees.\n' +
        '7. Explicitly NO visible borders, NO panel divisions, NO split frames, NO text, NO readable signage/letters, NO watermarks, NO UI overlays, NO artificial vignettes.\n' +
        'Write clearly and vividly so the final image looks like a handcrafted adventure-game matte painting wrapping around the viewer.',
      input:
        `Environment concept: "${idea}"\n` +
        (styleMood ? `Art direction & mood: "${styleMood}"\n` : '') +
        (acceptedText ? `\nInclude these approved creative details:\n${acceptedText}\n` : '') +
        rejectedText +
        (revisionNote ? `\nAdditional refinement request from the artist: "${revisionNote}"\n` : '') +
        '\nGenerate the complete copy-ready 360° equirectangular panorama prompt.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: PROMPT_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Gemini returned an empty prompt. Please try again.' });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err) {
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});

app.post('/api/gemini/analyze', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
  const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'image/jpeg';
  const mimeType = ['image/jpeg', 'image/png', 'image/webp'].includes(rawMime) ? rawMime : 'image/jpeg';
  const width = Number(req.body?.width) || 0;
  const height = Number(req.body?.height) || 0;
  const currentSliceCount = Number(req.body?.currentSliceCount) || 4;
  const scene = req.body?.scene && typeof req.body.scene === 'object' ? req.body.scene : {};

  if (!imageBase64 || imageBase64.length < 100) {
    res.status(400).json({ error: 'Missing image preview data for analysis.' });
    return;
  }

  const location = typeof scene.location === 'string' ? scene.location.trim() : '';
  const fingerprint = typeof scene.fingerprint === 'string' ? scene.fingerprint.trim() : '';
  const worldEra = typeof scene.worldEra === 'string' ? scene.worldEra.trim() : '';
  const timeOfDay = typeof scene.timeOfDay === 'string' ? scene.timeOfDay.trim() : '';
  const atmosphere = typeof scene.atmosphere === 'string' ? scene.atmosphere.trim() : '';
  const sceneNote = typeof scene.sceneNote === 'string' ? scene.sceneNote.trim() : '';

  const contextLines = [
    worldEra && `World / Era: ${worldEra}`,
    location && `Location: ${location}`,
    fingerprint && `Scene Fingerprint: ${fingerprint}`,
    timeOfDay && `Time of Day: ${timeOfDay}`,
    atmosphere && `Fog / Atmosphere: ${atmosphere}`,
    sceneNote && `Artist Note: ${sceneNote}`,
    width && height ? `Original Panorama Size: ${width} x ${height} px (currently planned as ${currentSliceCount} vertical slices)` : '',
  ].filter(Boolean);

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are the environment-restoration & prompt specialist inside Sesame Street View, a personal 360° panorama workstation for a developer creating adventure game backgrounds. ' +
        'The developer slices an existing 360° panorama into vertical strips (4 or 8 pieces), enhances each strip externally in an AI image tool for crisp high-definition quality, and stitches them back together. ' +
        'Analyze the attached panorama preview carefully using the provided Sesame Scene context (especially era, location, time of day, and atmosphere) so you correctly identify fuzzy or low-resolution period props (for example, VHS tape cases, CRT TVs, corded phones, cassette racks, 1990s signage, etc. in a 1996 setting) instead of misinterpreting them as modern objects. ' +
        'Write ONE cohesive, copy-ready master enhancement prompt (`enhancementPrompt`) that the developer can paste identically onto EVERY vertical slice so all pieces stay perfectly consistent and stitch cleanly. The master prompt MUST:\n' +
        '1. Anchor the exact art style, lighting, color temperature, time of day, atmosphere, and era observed in the full panorama.\n' +
        '2. Explicitly reference concrete materials and period-accurate props seen in the photo so the enhancer sharpens what is really there.\n' +
        '3. Use specific surface/clarity wording (crisp edges, resolved textures, clean details, zero compression smearing) instead of generic buzzwords like "8K masterpiece".\n' +
        '4. Lock strict 1:1 fidelity: preserve exact framing, composition, perspective, horizon line, and object placement — do NOT add, remove, move, crop, zoom, or rotate anything.\n' +
        '5. State clearly that the image is ONE vertical slice of a wider seamless 360° panorama: keep exposure, color, and crisp detail completely uniform all the way to the left, right, top, and bottom edges with NO vignette, NO border, NO frame, and NO edge fade.\n' +
        '6. Preserve period integrity (explicitly forbid modernizing props).',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text:
            (contextLines.length > 0
              ? `Sesame Scene Context:\n${contextLines.join('\n')}\n\n`
              : 'No Sesame Scene context provided yet — analyze visually from the image alone.\n\n') +
            'Analyze this panorama and produce a faithful summary, art style, lighting mood, detected props/details, blurry/risky weak spots, recommended slice count (4 or 8), ONE master enhancement prompt for enhancing vertical slices consistently, and a matching negative/avoid list.',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ANALYZE_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Gemini returned an empty analysis. Please try again.' });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err) {
    const friendly = getFriendlyGeminiError(err);
    res.status(friendly.status).json({ error: friendly.message });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sesame Street View studio running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
