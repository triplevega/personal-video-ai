import { strToU8, zipSync } from 'fflate';
import { readCharacter, sheetText } from './character-concept';

export type Template = 'character' | 'style';
export type Profile = 'test' | 'standard';
export type Reference = { id: string; file: File; caption: string; captionSource?: 'casting' | 'text' | 'manual' };
export type Draft = { template: Template; name: string; token: string; profile: Profile; refs: Reference[]; conceptCode?: string; castingCode?: string; castingMaster?: string; designBatch?: string; storyBrief?:string };
export const newDraft: Draft = { template: 'character', name: '', token: '', profile: 'test', refs: [] };
export const templates = {
  character: { label: 'Personnage', detail: 'Retrouve le même personnage dans plusieurs plans.', tip: 'Mélange portraits, plans en pied, angles et éclairages. Garde des traits reconnaissables d’une image à l’autre.', caption: 'a woman in a raincoat, three-quarter view, street lighting', name: 'Pilote des brumes' },
  style: { label: 'Style', detail: 'Retrouve la même direction artistique sur des sujets variés.', tip: 'Varie les sujets et les compositions tout en gardant un traitement visuel cohérent.', caption: 'a coastal town at dawn, wide view, muted colors', name: 'Aquarelle nocturne' },
} as const;
export const profiles = {
  test: { label: 'Essai léger', resolution: 384, steps: 300, rank: 16 },
  standard: { label: 'Standard', resolution: 512, steps: 800, rank: 32 },
} as const;
export const formats: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const limits = { count: 40, file: 10_000_000, total: 96_000_000 } as const;

export function projectSlug(name: string) {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

export function projectError(draft: Draft, step: number) {
  if (step <= 1 || step >= 4) {
    if (!projectSlug(draft.name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(projectSlug(draft.name))) return 'Choisis un nom de projet avec des lettres ou des chiffres (par exemple « ' + templates[draft.template].name + ' »).';
    if (!/^[a-z][a-z0-9_]{2,23}$/.test(draft.token.trim())) return 'Le mot déclencheur doit commencer par une lettre et contenir 3 à 24 caractères : minuscules, chiffres ou _ .';
  }
  if (step === 2 || step >= 4) {
    if (draft.refs.length < 3) return 'Ajoute au moins 3 images pour préparer un essai.';
  }
  if (step === 3 || step >= 4) {
    if (draft.refs.some(ref => !ref.caption.trim())) return 'Ajoute une légende pour chaque image.';
  }
  return '';
}

export function makeTrainingConfig(draft: Draft) {
  const name = projectSlug(draft.name);
  const base = `lora-projects/${name}`;
  const profile = profiles[draft.profile];
  return { job: 'extension', config: { name, process: [{
    type: 'sd_trainer', training_folder: `${base}/output`, device: 'cuda:0',
    network: { type: 'lora', linear: profile.rank, linear_alpha: profile.rank },
    save: { dtype: 'float16', save_every: profile.steps === 300 ? 150 : 200, max_step_saves_to_keep: 2 },
    datasets: [{ folder_path: `${base}/dataset`, caption_ext: 'txt', caption_dropout_rate: 0,
      num_frames: 1, fps: 24, do_i2v: false, resolution: [profile.resolution], cache_latents_to_disk: true, cache_text_embeddings: true }],
    train: { batch_size: 1, steps: profile.steps, gradient_checkpointing: true, cache_text_embeddings: true,
      noise_scheduler: 'flowmatch', timestep_type: 'weighted', optimizer: 'adamw8bit', lr: 0.0001, dtype: 'bf16', disable_sampling: true },
    model: { name_or_path: 'Wan-AI/Wan2.2-TI2V-5B-Diffusers', arch: 'wan22_5b', quantize: true, quantize_te: true, low_vram: true },
  }] } };
}

export function launchCommand(name: string) {
  return `python run.py "lora-projects/${projectSlug(name)}/training.json"`;
}

function formatCaption(token: string, value: string) {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.toLowerCase().split(/[ ,:]/, 1)[0] === token ? text : `${token}, ${text}`;
}

export async function makeTrainingZip(draft: Draft) {
  const issue = projectError(draft, 4);
  if (issue) throw new Error(issue);
  const prefix = `lora-projects/${projectSlug(draft.name)}`;
  const token = draft.token.trim();
  const sum = draft.refs.reduce((size, ref) => size + ref.file.size, 0);
  if (sum > limits.total || draft.refs.length > limits.count || draft.refs.some(ref => !formats[ref.file.type] || !ref.file.size || ref.file.size > limits.file)) {
    throw new Error('Un fichier ne respecte pas les limites du projet.');
  }
  const contents: Record<string, Uint8Array> = {};
  for (const [index, ref] of draft.refs.entries()) {
    const path = `${prefix}/dataset/ref-${String(index + 1).padStart(3, '0')}`;
    contents[`${path}.${formats[ref.file.type]}`] = new Uint8Array(await ref.file.arrayBuffer());
    contents[`${path}.txt`] = strToU8(formatCaption(token, ref.caption) + '\n');
  }
  const character = draft.template === 'character' && draft.conceptCode ? readCharacter(draft.conceptCode) : null;
  if(draft.template==='character'&&draft.storyBrief)contents[`${prefix}/FICHE-CASTING.txt`]=strToU8(draft.storyBrief+'\n');
  if (character) contents[`${prefix}/FICHE-PERSONNAGE.txt`] = strToU8(sheetText({ ...character, token }));
  contents[`${prefix}/training.json`] = strToU8(JSON.stringify(makeTrainingConfig(draft), null, 2) + '\n');
  contents[`${prefix}/LIRE-MOI.txt`] = strToU8([
    `Projet LoRA : ${draft.name.trim()} (${templates[draft.template].label})`, `Mot déclencheur : ${token}`, '',
    '1. Installe AI Toolkit avec Python, PyTorch et CUDA comme indiqué dans sa documentation.',
    '   https://github.com/ostris/ai-toolkit#installation',
    '2. Décompresse le ZIP dans le dossier AI Toolkit qui contient run.py.',
    '3. Depuis ce dossier, avec l’environnement Python d’AI Toolkit activé, lance :', '',
    launchCommand(draft.name), '',
    'Les premiers chargements peuvent nécessiter Internet. L’installation de ComfyUI à elle seule ne remplit pas le cache du moteur d’entraînement.',
    'Pour entraîner hors connexion, vérifie d’abord en ligne que le modèle, le VAE et le texte se chargent et qu’une étape d’entraînement se termine.',
    'Une fois les fichiers en cache, tu peux couper Internet et définir HF_HUB_OFFLINE=1 avant de relancer.',
    'Dans PowerShell : $env:HF_HUB_OFFLINE = "1"', '',
    'Le profil léger sert à tester la mémoire. Aucune compatibilité GPU n’est garantie. Ferme ComfyUI pendant l’entraînement pour libérer la mémoire.',
    `Vérifie les fichiers .safetensors dans ${prefix}/output/ après entraînement.`,
    'Pour les employer dans ComfyUI, place un LoRA entraîné dans models/loras et utilise le nœud Load LoRA Model Only dans un workflow Wan 2.2 5B adapté.', '',
  ].join('\n'));
  const bytes = zipSync(contents, { level: 0 });
  const result = new Uint8Array(bytes.byteLength);
  result.set(bytes);
  return new Blob([result], { type: 'application/zip' });
}
