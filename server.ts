import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_NAME = 'gemini-helium';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_BASE64_CHARS = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024;
const MAX_REPORT_TEXT_CHARS = 120_000;

const ALLOWED_ATTACHMENT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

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

function sanitizeAttachmentName(name: unknown): string {
  if (typeof name !== 'string') return 'uploaded-document';
  const cleaned = name.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f<>:"|?*]/g, '_').trim();
  return cleaned.slice(0, 120) || 'uploaded-document';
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
  blockType: 'document' | 'image';
}

function validateAttachmentPayload(raw: unknown): { ok: true; value: ValidatedAttachment } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed file attachment payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
    return {
      ok: false,
      error: `Unsupported attachment MIME type "${mimeType || 'unknown'}". Allowed types: PDF, PNG, JPEG, WebP.`,
    };
  }

  const rawBase64 = typeof obj.dataBase64 === 'string' ? obj.dataBase64.replace(/\s+/g, '') : '';
  if (!rawBase64 || rawBase64.length > MAX_BASE64_CHARS) {
    return {
      ok: false,
      error: 'Uploaded file is empty or exceeds the 10 MB maximum size limit.',
    };
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(rawBase64)) {
    return { ok: false, error: 'Uploaded file encoding is invalid.' };
  }

  const decoded = Buffer.from(rawBase64, 'base64');
  if (decoded.length === 0 || decoded.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Uploaded file exceeds the 10 MB maximum size limit.' };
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
      name: sanitizeAttachmentName(obj.name),
      mimeType,
      dataBase64: rawBase64,
      blockType: mimeType === 'application/pdf' ? 'document' : 'image',
    },
  };
}

const VALID_PROPERTY_KEYS = [
  'melting_point',
  'max_service_temp',
  'glass_transition_temp',
  'density',
  'youngs_modulus',
  'poissons_ratio',
  'yield_strength',
  'uts',
  'fracture_toughness',
  'plateau_stress',
  'densification_strain',
  'compression_set',
  'thermal_conductivity',
  'thermal_expansion',
  'fatigue_limit',
  'basquin_exponent',
  'creep_activation_energy',
  'creep_exponent',
  'creep_prefactor',
  'dpa_swelling_threshold',
  'corrosion_rate_ref',
  'ilss',
  'oxidation_rate_kp',
  'dielectric_strength',
];

const VALID_MODE_IDS = [
  'overheating',
  'thermal_shock',
  'thermal_expansion_mismatch',
  'yield_fracture',
  'buckling',
  'interlaminar_delamination',
  'fatigue',
  'creep',
  'corrosion',
  'oxidation_ablation',
  'radiation_damage',
  'dielectric_breakdown',
  'impact_energy',
  'impact_thermal_window',
  'impact_repeat_hits',
];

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
      enum: [
        'austenitic_steel',
        'refractory_metal',
        'titanium_alloy',
        'ceramic_composite',
        'metallic_glass',
        'polymer_composite',
        'dielectric_ceramic',
        'elastomer',
        'polymer_foam',
        'general_structural',
        'unsupported',
      ],
      description:
        'Material family inferred from the report composition. Use "elastomer" for rubbers/TPU/viscoelastic solid polymers, "polymer_foam" for cellular/PU/EVA/EPP/EPS foams, and "unsupported" if the material does not fit any supported engineering class (never guess composite or steel for an unrecognized material).',
    },
    useCase: {
      type: 'string',
      enum: [
        'hypersonic_thermal',
        'nuclear_fusion',
        'aerospace_structural',
        'marine_pressure',
        'high_voltage_electronics',
        'cryogenic_vessel',
        'industrial_chemical',
        'impact_protection',
        'general_mechanical',
      ],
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
  const extractJson = express.json({ limit: '16mb' });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', model: MODEL_NAME });
  });

  app.post('/api/extract', extractJson, async (req, res) => {
    try {
      const reportText =
        typeof req.body?.reportText === 'string'
          ? req.body.reportText.trim().slice(0, MAX_REPORT_TEXT_CHARS)
          : '';

      let validatedAttachment: ValidatedAttachment | null = null;
      if (req.body?.attachment !== undefined && req.body?.attachment !== null) {
        const check = validateAttachmentPayload(req.body.attachment);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        validatedAttachment = check.value;
      }

      if (!validatedAttachment && reportText.length < 25) {
        res.status(400).json({
          error:
            'Upload a material datasheet (PDF, image, or text file) or paste at least 25 characters of report text.',
        });
        return;
      }

      const systemInstruction =
        'You are a strict engineering data extraction parser. Extract ONLY physical material properties explicitly stated with numbers in the provided material report or uploaded datasheet document/image. For every property, return the exact numeric value and exact unit as printed in the source (do NOT silently rescale numbers), and copy the exact verbatim sourceSentence (or table row) containing that number. NEVER invent, interpolate, or silently fill missing properties—omit any property not explicitly reported. Never invent physics equations. Classify materialClass accurately ("polymer_foam" for cellular/PU/EVA/EPP/EPS foams, "elastomer" for rubbers/TPU/viscoelastic elastomers, or "unsupported" if the material does not genuinely fit any listed engineering class—never force an unsupported material into ceramic_composite or general_structural). Only populate suggestedServiceConditions fields that are explicitly mentioned in the report.';

      const textPrompt = validatedAttachment
        ? `Extract explicit material properties, material class, intended use case, and applicable failure modes from the attached file "${validatedAttachment.name}"${
            reportText ? ` and these supplemental notes:\n\n---\n${reportText}\n---` : '.'
          }\n\nAlso include a brief verbatim documentExcerpt capturing the key technical sentences/rows used.\n\n${PROPERTY_UNIT_GUIDE}`
        : `Extract explicit material properties, material class, intended use case, and applicable failure modes from this report:\n\n---\n${reportText}\n---\n\n${PROPERTY_UNIT_GUIDE}`;

      const input = validatedAttachment
        ? [
            {
              type: validatedAttachment.blockType,
              mime_type: validatedAttachment.mimeType,
              data: validatedAttachment.dataBase64,
            },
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
        sourceFileName: validatedAttachment?.name ?? null,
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

  // Handle oversized JSON payloads cleanly as JSON instead of HTML error pages
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Uploaded payload exceeds the 10 MB server limit.' });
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
    app.get('*', (_req, res) => {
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
