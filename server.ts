import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  ALL_FAILURE_MODE_IDS,
  MATERIAL_CLASS_LABELS,
  PROPERTY_DEFINITIONS,
  USE_CASE_LABELS,
} from './src/engine/types.ts';
import {
  ALLOWED_BINARY_MIME_TYPES,
  MAX_REPORT_TEXT_CHARS,
  MAX_TOTAL_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  sanitizeFilename,
} from './src/engine/fileUpload.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-helium';
const MAX_BASE64_CHARS = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024;

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.',
    );
  }
  if (!cachedClient || cachedClient.apiKey !== apiKey) {
    cachedClient = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedClient.client;
}

function classifyGeminiError(err: unknown): { status: number; message: string; retryable: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: raw, retryable: false };
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Verify your API key in Settings > Secrets.',
      retryable: false,
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Wait a moment or check quota in Settings > Secrets.',
      retryable: true,
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('fetch failed') || raw.includes('ECONNRESET')) {
    return {
      status: 503,
      message: 'Gemini API is temporarily unavailable. Please retry in a moment.',
      retryable: true,
    };
  }
  return {
    status: 502,
    message: `Gemini API request failed: ${raw}`,
    retryable: false,
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const classified = classifyGeminiError(err);
      if (!classified.retryable || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt++;
    }
  }
}

function verifyMagicBytes(mimeType: string, buf: Buffer): boolean {
  if (buf.length < 12) return false;
  switch (mimeType) {
    case 'application/pdf':
      // PDF header "%PDF-" (may appear within first 1024 bytes on some linearized PDFs)
      return buf.subarray(0, Math.min(buf.length, 1024)).includes(Buffer.from('%PDF-'));
    case 'image/png':
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/webp':
      return (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

interface ValidatedAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
  decodedBytes: number;
  blockType: 'document' | 'image';
}

function validateAttachmentPayload(raw: unknown): { ok: true; value: ValidatedAttachment } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed file attachment payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_BINARY_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: `Unsupported attachment MIME type "${mimeType || 'unknown'}". Allowed types: PDF, PNG, JPEG, WebP.`,
    };
  }

  const rawBase64 = typeof obj.dataBase64 === 'string' ? obj.dataBase64.replace(/\s+/g, '') : '';
  if (!rawBase64 || rawBase64.length > MAX_BASE64_CHARS) {
    return {
      ok: false,
      error: 'Uploaded file is empty or exceeds the 10 MB maximum per-file size limit.',
    };
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(rawBase64)) {
    return { ok: false, error: 'Uploaded file encoding is invalid.' };
  }

  const decoded = Buffer.from(rawBase64, 'base64');
  if (decoded.length === 0 || decoded.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Uploaded file exceeds the 10 MB maximum per-file size limit.' };
  }
  if (!verifyMagicBytes(mimeType, decoded)) {
    return {
      ok: false,
      error: `Uploaded file content does not match declared type (${mimeType}).`,
    };
  }

  return {
    ok: true,
    value: {
      name: typeof obj.name === 'string' ? sanitizeFilename(obj.name) : 'uploaded-document',
      mimeType,
      dataBase64: rawBase64,
      decodedBytes: decoded.length,
      blockType: mimeType === 'application/pdf' ? 'document' : 'image',
    },
  };
}

const VALID_PROPERTY_KEYS = PROPERTY_DEFINITIONS.map((def) => def.key);
const VALID_MATERIAL_CLASSES = Object.keys(MATERIAL_CLASS_LABELS);
const VALID_USE_CASES = Object.keys(USE_CASE_LABELS);
const VALID_MODE_IDS = [...ALL_FAILURE_MODE_IDS];

const PROPERTY_UNIT_GUIDE = `Canonical property keys and preferred units:
- melting_point (K or °C)
- max_service_temp (K or °C)
- glass_transition_temp (K or °C, viscoelastic T_g for elastomers/foams/polymers)
- density (kg/m³, g/cm³, or lb/ft³)
- youngs_modulus (GPa, MPa, or kPa — tensile, compressive, or flexural modulus; keep exact number and unit from source)
- poissons_ratio (dimensionless)
- yield_strength (MPa, kPa, or ksi)
- uts (MPa, kPa, or ksi)
- fracture_toughness (MPa·√m)
- plateau_stress (MPa or kPa — foam/elastomer compressive plateau or crush stress, CFD/CLD)
- densification_strain (dimensionless 0–1 or % strain at foam lock-up/densification)
- compression_set (% permanent residual set per ASTM D3574 / D395)
- thermal_conductivity (W/(m·K))
- thermal_expansion (10⁻⁶/K)
- fatigue_limit (MPa at 10^7 cycles)
- basquin_exponent (negative dimensionless)
- creep_activation_energy (kJ/mol)
- creep_exponent (dimensionless)
- creep_prefactor (s⁻¹·MPa⁻ⁿ)
- dpa_swelling_threshold (dpa)
- corrosion_rate_ref (mm/yr)
- ilss (MPa, interlaminar shear strength)
- oxidation_rate_kp (mm²/hr, parabolic oxidation constant)
- dielectric_strength (kV/mm)`;

const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    materialName: { type: 'string', description: 'Material designation or name from the report.' },
    materialClass: {
      type: 'string',
      enum: VALID_MATERIAL_CLASSES,
      description:
        'Material family inferred from the report composition. Use "elastomer" for rubbers/TPU/viscoelastic solid polymers, "polymer_foam" for cellular/PU/EVA/EPP/EPS foams, and "unsupported" for aerogels, xerogels, cryogels, porous ceramics, ceramic fiber blankets, hydrogels, or any material that does not genuinely fit the listed dense/polymer classes (NEVER force an aerogel or porous insulation into ceramic_composite).',
    },
    useCase: {
      type: 'string',
      enum: VALID_USE_CASES,
      description: 'Intended engineering application / service environment described in the report.',
    },
    documentExcerpt: {
      type: 'string',
      description:
        'When extracting from an uploaded PDF or image, provide a concise verbatim plain-text transcript of the key technical paragraphs/table rows containing the extracted values.',
    },
    extractedProperties: {
      type: 'array',
      description:
        'ONLY properties explicitly present with numeric values in the text or document. Never estimate or fill missing properties.',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', enum: VALID_PROPERTY_KEYS },
          value: { type: 'number', description: 'Nominal numeric value as stated in source.' },
          min: { type: 'number', description: 'Lower bound if range or ± uncertainty is stated.' },
          max: { type: 'number', description: 'Upper bound if range or ± uncertainty is stated.' },
          unit: { type: 'string', description: 'Unit exactly as written in the report.' },
          rawValueText: { type: 'string', description: 'Short snippet of the numeric expression.' },
          sourceSentence: {
            type: 'string',
            description: 'Exact verbatim sentence or table row copied from the input report/document containing this value.',
          },
          sourceFileName: {
            type: 'string',
            description: 'Exact filename of the uploaded source document or text file containing this value, when files are attached.',
          },
        },
        required: ['key', 'value', 'unit', 'sourceSentence'],
      },
    },
    suggestedModes: {
      type: 'array',
      description:
        'Applicability assessment for the 15 closed physics library failure modes based on material type and intended use.',
      items: {
        type: 'object',
        properties: {
          modeId: { type: 'string', enum: VALID_MODE_IDS },
          applicable: { type: 'boolean' },
          rationale: { type: 'string', description: '1 concise sentence grounded in the source report.' },
        },
        required: ['modeId', 'applicable', 'rationale'],
      },
    },
    suggestedServiceConditions: {
      type: 'object',
      description:
        'ONLY expected service conditions explicitly mentioned or directly required by the report. Omit any field not stated in the report.',
      properties: {
        operatingTempK: { type: 'number' },
        deltaTempK: { type: 'number' },
        appliedStressMPa: { type: 'number' },
        cyclicStressAmpMPa: { type: 'number' },
        serviceHours: { type: 'number' },
        neutronDoseDpa: { type: 'number' },
        corrosiveEnvSeverity: { type: 'number' },
        wallThicknessMm: { type: 'number' },
        unsupportedSpanMm: { type: 'number' },
        interlaminarShearMPa: { type: 'number' },
        electricFieldKVmm: { type: 'number' },
        matingCtePpmK: { type: 'number' },
        oxidizingAtmosphere: { type: 'boolean' },
        impactEnergyJ: { type: 'number' },
        impactAreaCm2: { type: 'number' },
        padThicknessMm: { type: 'number' },
        impactTempMinK: { type: 'number' },
        impactTempMaxK: { type: 'number' },
        impactRepeatCount: { type: 'number' },
        impactForceLimitKN: { type: 'number' },
      },
    },
  },
  required: ['materialName', 'materialClass', 'useCase', 'extractedProperties', 'suggestedModes'],
};

const NARRATIVE_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description:
        '3-4 concise sentences summarizing the material profile, selected test battery, and governing failure margin using ONLY provided numbers.',
    },
    dominantVulnerabilities: {
      type: 'string',
      description:
        '3-5 sentences explaining the top-ranked failure modes, coupled interactions, and 90% confidence intervals exactly as computed.',
    },
    uncertaintyAndLimits: {
      type: 'string',
      description:
        '3-4 sentences explaining which uncertain or assumed inputs dominate sensitivity and explicitly naming unassessable and excluded modes.',
    },
    verificationRecommendations: {
      type: 'string',
      description:
        '3-4 concrete physical laboratory tests prioritized to close the largest uncertainty or missing-data gaps.',
    },
  },
  required: [
    'executiveSummary',
    'dominantVulnerabilities',
    'uncertaintyAndLimits',
    'verificationRecommendations',
  ],
};

async function runStructuredInteraction(params: {
  systemInstruction: string;
  input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
  schema: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const ai = getGeminiClient();
  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      system_instruction: params.systemInstruction,
      input: params.input,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: params.schema,
      },
    }),
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Model returned an empty structured response.');
  }
  return JSON.parse(rawText) as Record<string, unknown>;
}

async function startServer() {
  const app = express();
  const standardJson = express.json({ limit: '1mb' });
  const extractJson = express.json({ limit: '32mb' });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', model: MODEL_NAME });
  });

  app.post('/api/extract', extractJson, async (req, res) => {
    try {
      const reportText =
        typeof req.body?.reportText === 'string'
          ? req.body.reportText.trim().slice(0, MAX_REPORT_TEXT_CHARS)
          : '';

      // Support both new `attachments: [...]` array and legacy single `attachment`
      const rawAttachments: unknown[] = Array.isArray(req.body?.attachments)
        ? req.body.attachments
        : req.body?.attachment !== undefined && req.body?.attachment !== null
          ? [req.body.attachment]
          : [];

      if (rawAttachments.length > MAX_UPLOAD_FILES) {
        res.status(400).json({
          error: `Up to ${MAX_UPLOAD_FILES} files can be attached per extraction request.`,
        });
        return;
      }

      const validatedAttachments: ValidatedAttachment[] = [];
      let totalBinaryBytes = 0;
      for (const rawAtt of rawAttachments) {
        const check = validateAttachmentPayload(rawAtt);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        totalBinaryBytes += check.value.decodedBytes;
        if (totalBinaryBytes > MAX_TOTAL_UPLOAD_BYTES) {
          res.status(413).json({
            error: 'Combined uploaded PDF/image files exceed the 20 MB total server limit.',
          });
          return;
        }
        validatedAttachments.push(check.value);
      }

      if (validatedAttachments.length === 0 && reportText.length < 25) {
        res.status(400).json({
          error:
            'Upload one or more material datasheets (PDF, image, or text files) or paste at least 25 characters of report text.',
        });
        return;
      }

      const systemInstruction =
        'You are a strict engineering data extraction parser. Extract ONLY physical material properties explicitly stated with numbers and matching physical units in the provided material report(s) or uploaded datasheet document(s)/image(s). When multiple files are provided, synthesize all explicitly reported properties for the material across every file and record the exact sourceFileName for each extracted property. NEVER extract test parameters such as crosshead speed (mm/min), specimen dimensions (mm), or test durations (h) as strength (MPa) or modulus (GPa). For every property, return the exact numeric value and exact unit as printed in the source (do NOT silently rescale numbers), and copy the exact verbatim sourceSentence (or table row) containing that number and unit. NEVER invent, interpolate, or silently fill missing properties—omit any property not explicitly reported. Never invent physics equations. Classify materialClass accurately ("polymer_foam" for cellular/PU/EVA/EPP/EPS foams, "elastomer" for rubbers/TPU/viscoelastic elastomers, and "unsupported" for aerogels, xerogels, cryogels, porous ceramics, ceramic fiber blankets, hydrogels, or any material that does not genuinely fit a listed dense engineering class—NEVER force an aerogel into ceramic_composite). Only populate suggestedServiceConditions fields that are explicitly mentioned in the reports.';

      const fileListLabel = validatedAttachments.map((a) => `"${a.name}"`).join(', ');
      const textPrompt =
        validatedAttachments.length > 0
          ? `Extract explicit material properties, material class, intended use case, and applicable failure modes across the attached ${
              validatedAttachments.length === 1 ? `file ${fileListLabel}` : `${validatedAttachments.length} files (${fileListLabel})`
            }${
              reportText ? ` and the following text report(s) / notes:\n\n---\n${reportText}\n---` : '.'
            }\n\nFor each extracted property, include the exact sourceFileName it came from and copy the verbatim sourceSentence. Also include a brief verbatim documentExcerpt capturing the key technical sentences/rows used.\n\n${PROPERTY_UNIT_GUIDE}`
          : `Extract explicit material properties, material class, intended use case, and applicable failure modes from the following report(s):\n\n---\n${reportText}\n---\n\nIf multiple "=== Source File: ... ===" sections are present, record the exact sourceFileName for each extracted property.\n\n${PROPERTY_UNIT_GUIDE}`;

      const input =
        validatedAttachments.length > 0
          ? [
              ...validatedAttachments.flatMap((att, idx) => [
                {
                  type: 'text' as const,
                  text: `Attached file ${idx + 1} of ${validatedAttachments.length}: "${att.name}"`,
                },
                {
                  type: att.blockType,
                  mime_type: att.mimeType,
                  data: att.dataBase64,
                },
              ]),
              {
                type: 'text' as const,
                text: textPrompt,
              },
            ]
          : textPrompt;

      const parsed = await runStructuredInteraction({
        systemInstruction,
        input,
        schema: EXTRACTION_SCHEMA,
      });

      res.json({
        ...parsed,
        sourceFileName: validatedAttachments[0]?.name ?? null,
        sourceFileNames: validatedAttachments.map((a) => a.name),
        model: MODEL_NAME,
      });
    } catch (err) {
      const { status, message } = classifyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/explain-report', standardJson, async (req, res) => {
    try {
      const payload = req.body;
      if (!payload || typeof payload.materialName !== 'string' || !Array.isArray(payload.screeningSummary)) {
        res.status(400).json({ error: 'Invalid computed report payload.' });
        return;
      }

      const parsed = await runStructuredInteraction({
        systemInstruction:
          'You are a rigorous materials reliability engineer writing a technical commentary on deterministic simulation outputs. STRICT RULE: Code has already computed every number, interval, test selection decision, and rank below. You must ONLY explain the provided numbers, sensitivities, assumptions, and missing-data gaps. NEVER invent new equations, never recalculate or alter any number, and be explicitly upfront about assumed inputs, excluded tests, and unassessable failure modes.',
        input: `Write the structured engineering explanation for this deterministic analysis snapshot:\n\n${JSON.stringify(payload)}`,
        schema: NARRATIVE_SCHEMA,
      });

      res.json({
        ...parsed,
        generatedAt: new Date().toISOString(),
        model: MODEL_NAME,
      });
    } catch (err) {
      const { status, message } = classifyGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Unknown API routes always return JSON 404 instead of falling through to Vite or index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Handle malformed JSON, oversized payloads, and unexpected API errors cleanly as JSON
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object') {
      const errType = 'type' in err ? (err as { type?: string }).type : undefined;
      if (errType === 'entity.too.large') {
        res.status(413).json({ error: 'Uploaded files exceed the 20 MB total server limit.' });
        return;
      }
      if (errType === 'entity.parse.failed' || (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400)) {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
    }
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: 'Internal server error.' });
      return;
    }
    next(err);
  });

  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start' ||
    process.argv.includes('--production');
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      // Never serve index.html for missing static assets (.js, .css, .map, images, fonts)
      if (/\.[a-z0-9]{1,8}$/i.test(req.path)) {
        res.status(404).type('text/plain').send('Asset not found.');
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`LimitState server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
