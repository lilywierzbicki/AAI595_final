import type { AnatomyContent, AnatomyStructure, ExplorerCategory, ScenarioId, StructureId } from '../api/types';

// Bundled at build time from shared/anatomy.json (CONTRACT §5) so exploration
// works even when the backend is offline. If the file is absent, a minimal,
// names-only fallback is used and the UI says that detailed notes are missing.
const found = import.meta.glob<AnatomyContent>('../../../shared/anatomy.json', { eager: true, import: 'default' });
const bundled: AnatomyContent | undefined = Object.values(found)[0];

const FALLBACK_NAMES: Record<StructureId, [string, ExplorerCategory]> = {
  right_atrium: ['Right atrium', 'chambers'], left_atrium: ['Left atrium', 'chambers'],
  right_ventricle: ['Right ventricle', 'chambers'], left_ventricle: ['Left ventricle', 'chambers'],
  myocardium: ['Heart muscle (myocardium)', 'chambers'], aorta: ['Aorta', 'vessels'],
  pulmonary_trunk: ['Pulmonary trunk', 'vessels'], pulmonary_veins: ['Pulmonary veins', 'vessels'],
  superior_vena_cava: ['Superior vena cava', 'vessels'], inferior_vena_cava: ['Inferior vena cava', 'vessels'],
  coronary_rca: ['Right coronary artery', 'coronary'], coronary_lad: ['Left anterior descending artery', 'coronary'],
  coronary_lcx: ['Left circumflex artery', 'coronary'], tricuspid_valve: ['Tricuspid valve', 'valves'],
  pulmonary_valve: ['Pulmonary valve', 'valves'], mitral_valve: ['Mitral valve', 'valves'], aortic_valve: ['Aortic valve', 'valves'],
  sa_node: ['Sinoatrial node', 'conduction'], av_node: ['Atrioventricular node', 'conduction'], his_purkinje: ['His–Purkinje system', 'conduction'],
};

const fallback: AnatomyContent = {
  version: 'fallback',
  structures: (Object.keys(FALLBACK_NAMES) as StructureId[]).map((id) => ({
    id, name: FALLBACK_NAMES[id][0], category: FALLBACK_NAMES[id][1], summary: '', normalFunction: '',
    relatedConditions: [], reasonableNextSteps: [], seekCareWhen: [], sources: [],
  })),
  categories: [
    { id: 'chambers', title: 'Chambers', description: '', structureIds: ['right_atrium', 'left_atrium', 'right_ventricle', 'left_ventricle'] },
    { id: 'valves', title: 'Valves', description: '', structureIds: ['tricuspid_valve', 'pulmonary_valve', 'mitral_valve', 'aortic_valve'] },
    { id: 'coronary', title: 'Coronary arteries', description: '', structureIds: ['coronary_rca', 'coronary_lad', 'coronary_lcx'] },
    { id: 'vessels', title: 'Major vessels', description: '', structureIds: ['aorta', 'pulmonary_trunk', 'pulmonary_veins', 'superior_vena_cava', 'inferior_vena_cava'] },
    { id: 'circulation', title: 'Blood circulation', description: '', structureIds: [] },
    { id: 'conduction', title: 'Electrical conduction', description: '', structureIds: ['sa_node', 'av_node', 'his_purkinje'] },
  ],
  scenarios: [],
};

export const anatomy: AnatomyContent = bundled ?? fallback;
export const anatomyIsFallback = !bundled;
export const anatomyDisclaimer: string =
  (bundled as unknown as { disclaimer?: string })?.disclaimer ??
  'Educational anatomy. These descriptions explain how a typical heart works; they do not describe anything in your own heart.';

const byId = new Map<string, AnatomyStructure>(anatomy.structures.map((s) => [s.id, s]));
export const getStructure = (id: string | null | undefined) => (id ? byId.get(id) : undefined);
export const getCategory = (id: ExplorerCategory | null | undefined) => anatomy.categories.find((c) => c.id === id);
export const getScenario = (id: ScenarioId) => anatomy.scenarios.find((s) => s.id === id);
export const structureName = (id: string) => byId.get(id)?.name ?? id.replace(/_/g, ' ');
