import type { CourseScene } from './course-data';

/**
 * Search words for the detailed 3D models shown under our own lesson scene.
 * English words find far better models. Abstract math scenes get none.
 */
const BY_MODE: Record<string, string> = {
  'lab:method': 'science laboratory equipment',
  'lab:safety': 'chemistry laboratory',
  'lab:equipment': 'laboratory glassware',
  'measure:length': 'ruler measuring tape',
  'measure:mass': 'balance scale weights',
  'measure:units': 'measuring instruments',
  'measure:area': 'measuring tape',
  'motion:speed': 'car low poly',
  'motion:relative': 'train locomotive',
  'motion:graph': 'speedometer',
  'forces:arrows': 'pulley lever simple machine',
  'forces:spring': 'spring coil',
  'forces:friction': 'tyre wheel',
  'forces:air': 'parachute',
  'forces:work': 'crane construction',
  'solar:system': 'solar system planets',
  'solar:moon': 'moon',
  'solar:stars': 'milky way galaxy',
  'particles:states': 'ice cube water',
  'particles:metals': 'metal crystal lattice',
  'particles:heat': 'thermometer',
  'particles:dissolve': 'salt crystal',
  'particles:density': 'iceberg',
  'particles:atoms': 'atom model',
  'ph:scale': 'chemistry beaker',
  'ph:indicators': 'test tube rack',
  'mixtures:mix': 'chemistry flask',
  'mixtures:compare': 'water molecule',
  'mixtures:separate': 'distillation apparatus',
  'mixtures:solubility': 'crystal mineral',
  'cell:animal': 'animal cell',
  'cell:plant': 'plant cell',
  'cell:specialized': 'neuron cell',
  'cell:tissue': 'human heart anatomy',
  'cell:organs': 'human organs anatomy',
  'body:skeleton': 'human skeleton',
  'body:muscles': 'human muscles anatomy',
  'classify:kingdoms': 'mushroom',
  'classify:animals': 'animal',
  'classify:plants': 'flower plant',
  'classify:species': 'dog breed',
  'classify:variation': 'leaf',
  'microbes:types': 'bacteria',
  'microbes:pasteur': 'microscope',
  'microbes:food': 'bread',
  'microbes:disease': 'virus',
  'microbes:decay': 'apple',
  'foodweb:web': 'forest animals',
  'foodweb:human': 'fish',
  'foodweb:protect': 'snow leopard',
  'foodweb:energy': 'tree',
  'foodweb:adapt': 'camel',
  'leaf:light': 'leaf',
  'leaf:water': 'plant roots',
};

const BY_SCENE: Record<string, string> = {
  lab: 'laboratory equipment', measure: 'measuring instruments', motion: 'car', forces: 'simple machine',
  solar: 'solar system', particles: 'atom model', ph: 'chemistry beaker', mixtures: 'chemistry flask',
  cell: 'animal cell', body: 'human skeleton', classify: 'animal', microbes: 'bacteria', foodweb: 'forest animals', leaf: 'leaf',
};

export function webModelQuery(scene: CourseScene): string {
  switch (scene.kind) {
    case 'own': return BY_MODE[`${scene.scene}:${scene.mode ?? ''}`] ?? BY_SCENE[scene.scene] ?? '';
    case 'molecule': return `${scene.id} molecule`;
    case 'reaction': return 'chemistry laboratory';
    case 'pendulum': return 'pendulum clock';
    case 'circuit': return 'electric circuit';
    case 'collision': return "newton's cradle";
    default: return '';
  }
}
