// Builds the optimized models in public/assets from the originals in assets-source.
// The originals are only read, never changed.
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { copyToDocument, dedup, joinPrimitives, mergeDocuments, normals, prune, resample, simplify, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { halvePng } from './halve-png.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = path.join(ROOT, 'assets-source');
// Tests may ask for a build with other textures, in a folder of their own: node tools/build-assets.mjs <folder> <texture,texture>
const OUTPUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'public/assets');
const io = new NodeIO();
const read = (file) => io.read(path.join(SOURCE, file));

/** Textures that are stored at half their original size, 512 x 512. Pictures from close by look the same, see tests/textures.mjs. */
const SMALL_TEXTURES = ['ranger_texture', 'knight_texture', 'hexagons_medieval', 'dungeon_texture', 'forest_texture'];
const HALVED = process.argv[2] ? (process.argv[3] ?? '').split(',') : SMALL_TEXTURES;

const FOREST = [
  'Tree_1_A', 'Tree_1_B', 'Tree_1_C', 'Tree_2_A', 'Tree_2_B', 'Tree_2_C', 'Tree_2_D',
  'Tree_3_A', 'Tree_3_B', 'Tree_4_A', 'Tree_4_B', 'Tree_4_C',
  'Bush_1_B', 'Bush_1_D', 'Bush_1_E', 'Bush_2_C', 'Bush_3_A', 'Bush_4_C',
  'Grass_1_A_Singlesided', 'Grass_1_B_Singlesided', 'Grass_1_C_Singlesided', 'Grass_1_D_Singlesided',
  'Grass_2_B_Singlesided', 'Grass_2_C_Singlesided',
  'Rock_1_A', 'Rock_1_D', 'Rock_1_G', 'Rock_1_J', 'Rock_1_K', 'Rock_1_L', 'Rock_1_M', 'Rock_1_N', 'Rock_1_P',
  'Rock_2_B', 'Rock_2_D', 'Rock_3_G', 'Rock_3_K', 'Rock_3_M', 'Rock_3_N', 'Rock_3_Q', 'Rock_3_R',
].map((name) => `${name}_Color1`);

const PLAYER_CLIPS = {
  'Rig_Medium_General.glb': ['Idle_A', 'Interact'],
  'Rig_Medium_MovementBasic.glb': ['Walking_A', 'Running_A', 'Jump_Start', 'Jump_Idle', 'Jump_Land'],
};

/** Knight head on the Ranger outfit, without cape or quiver, as one mesh. */
async function buildAeren() {
  const document = await read('adventurers/characters/Ranger.glb');
  const knight = await read('adventurers/characters/Knight.glb');
  const nodes = new Map(document.getRoot().listNodes().map((node) => [node.getName(), node]));
  const body = nodes.get('Ranger_Body');
  const head = knight.getRoot().listNodes().find((node) => node.getName() === 'Knight_Head');
  const boneMap = matchBones(head.getSkin(), body.getSkin());

  const outfit = ['Body', 'ArmLeft', 'ArmRight', 'LegLeft', 'LegRight'].flatMap((part) =>
    nodes.get(`Ranger_${part}`).getMesh().listPrimitives(),
  );
  const headPrimitives = head.getMesh().listPrimitives();
  const copies = copyToDocument(document, knight, headPrimitives);
  const headCopy = joinPrimitives(headPrimitives.map((primitive) => copies.get(primitive)));
  renumberBones(headCopy, boneMap);
  const mesh = document.createMesh('Aeren')
    .addPrimitive(joinPrimitives(outfit))
    .addPrimitive(headCopy);
  body.setMesh(mesh).setName('Aeren');
  for (const [name, node] of nodes) {
    if (node !== body && node.getMesh()) node.dispose();
    else if (name === 'Rig_Medium') node.setName('Aeren_Rig');
  }
  return finish(document);
}

/**
 * The models list the same bones in different orders. Returns the bone number in
 * `to` for each bone number in `from`, after checking that the bind poses match.
 */
function matchBones(from, to) {
  const names = (skin) => skin.listJoints().map((joint) => joint.getName());
  const target = names(to);
  const fromPose = from.getInverseBindMatrices();
  const toPose = to.getInverseBindMatrices();
  return names(from).map((name, index) => {
    const match = target.indexOf(name);
    if (match < 0) throw new Error(`The outfit has no bone named ${name}`);
    const expected = toPose.getElement(match, []);
    const difference = Math.max(...fromPose.getElement(index, []).map((value, i) => Math.abs(value - expected[i])));
    if (difference > 1e-3) throw new Error(`The bind pose of ${name} differs by ${difference}`);
    return match;
  });
}

function renumberBones(primitive, map) {
  const joints = primitive.getAttribute('JOINTS_0');
  for (let i = 0, element = []; i < joints.getCount(); i++) {
    joints.setElement(i, joints.getElement(i, element).map((bone) => map[bone]));
  }
}

/** Only the clips the game plays, without the mannequin mesh stored beside them. */
async function buildAnimations() {
  const document = new Document();
  for (const [file, clips] of Object.entries(PLAYER_CLIPS)) {
    const source = await read(`animations/Rig_Medium/${file}`);
    for (const animation of source.getRoot().listAnimations()) {
      if (clips.includes(animation.getName())) continue;
      // Samplers left behind would keep the unused keyframes in the file.
      for (const part of [...animation.listChannels(), ...animation.listSamplers()]) part.dispose();
      animation.dispose();
    }
    for (const mesh of source.getRoot().listMeshes()) mesh.dispose();
    for (const skin of source.getRoot().listSkins()) skin.dispose();
    mergeDocuments(document, source);
  }
  shareSkeleton(document);
  return finish(document, resample());
}

/** Both source files carry the same bones. Point every clip at the first set. */
function shareSkeleton(document) {
  const root = document.getRoot();
  const first = new Map();
  const [scene, ...extraScenes] = root.listScenes();
  scene.traverse((node) => first.set(node.getName(), node));
  for (const channel of root.listAnimations().flatMap((animation) => animation.listChannels())) {
    const name = channel.getTargetNode().getName();
    if (!first.has(name)) throw new Error(`Bone ${name} is missing`);
    channel.setTargetNode(first.get(name));
  }
  const keep = new Set(first.values());
  for (const node of root.listNodes()) if (!keep.has(node)) node.dispose();
  for (const extra of extraScenes) extra.dispose();
}

/** Bridges and water plants, from two packs with one texture each. */
const RIVERSIDE = [
  'hexagon/building_bridge_A', 'hexagon/waterlily_A', 'hexagon/waterlily_B',
  'hexagon/waterplant_A', 'hexagon/waterplant_B', 'hexagon/waterplant_C',
  'dungeon/floor_wood_large', 'dungeon/floor_wood_large_dark',
];

/** Willowbrook. Its texture is the one in the riverside kit, so it is not stored again. */
const VILLAGE = [
  'building_home_A_blue', 'building_home_B_blue', 'building_tavern_yellow', 'building_market_yellow',
  'building_blacksmith_blue', 'building_windmill_blue', 'building_well_blue', 'building_grain', 'fence_wood_straight',
  'barrel', 'crate_A_big', 'crate_B_small', 'crate_open', 'sack', 'wheelbarrow', 'bucket_water', 'resource_lumber', 'pallet',
].map((name) => `hexagon/${name}`);

/** Caves and ruins. Their texture is in the riverside kit too. */
const RUINS = [
  'wall', 'wall_broken', 'wall_sloped', 'wall_gated', 'rubble_large', 'rubble_half', 'pillar', 'column', 'barrier',
  'floor_tile_large', 'floor_tile_large_rocks', 'floor_tile_small', 'floor_tile_small_broken_A', 'stairs_long_modular_center',
  'torch', 'torch_lit', 'torch_mounted', 'candle_triple', 'barrel_large', 'box_large', 'table_medium_broken', 'banner_patternA_green',
].map((name) => `dungeon/${name}`);

/** Things that open and move. They are small and seen from close by, so there are no light versions. */
const RUINS_DETAILS = ['chest', 'chest_gold', 'coin'].map((name) => `dungeon/${name}`);

const buildForest = () => buildKit('Forest', FOREST.map((name) => `forest/models/${name}`));
const buildRiverside = () => buildKit('Riverside', RIVERSIDE);

/** Joins separate models into one file. Models from the same pack share their texture. */
async function buildKit(title, names, extend = () => {}) {
  const document = new Document();
  const scene = document.createScene(title);
  for (const name of names) {
    const source = await read(`${name}.gltf`);
    const map = mergeDocuments(document, source);
    for (const sourceScene of source.getRoot().listScenes()) {
      const copy = map.get(sourceScene);
      for (const node of copy.listChildren()) scene.addChild(node);
      copy.dispose();
    }
  }
  document.getRoot().setDefaultScene(scene);
  extend(document, scene);
  return finish(document);
}

/** Copies one upright bar and one rail of the iron grid out of the gated wall, for the gate that moves and for its lever. */
function addIronParts(document, scene) {
  const wall = document.getRoot().listNodes().find((node) => node.getName() === 'wall_gated').getMesh().listPrimitives()[0];
  const parts = { gate_bar: [[0.18, 0.6, -0.08], [0.32, 3.1, 0.08]], gate_rail: [[-1.82, 1.03, -0.07], [1.82, 1.16, 0.07]] };
  const names = ['POSITION', 'NORMAL', 'TEXCOORD_0'];
  for (const [name, [low, high]] of Object.entries(parts)) {
    const position = wall.getAttribute('POSITION');
    const index = wall.getIndices();
    const kept = [];
    for (let i = 0; i < index.getCount(); i += 3) {
      const corners = [0, 1, 2].map((k) => index.getScalar(i + k));
      if (corners.every((corner) => position.getElement(corner, []).every((value, axis) => value >= low[axis] && value <= high[axis]))) kept.push(...corners);
    }
    if (kept.length !== 36) throw new Error(`${name} should be a box, but has ${kept.length / 3} triangles`);
    const primitive = document.createPrimitive().setMaterial(wall.getMaterial());
    for (const attribute of names) {
      const from = wall.getAttribute(attribute);
      const values = new Float32Array(kept.flatMap((corner) => from.getElement(corner, [])));
      primitive.setAttribute(attribute, document.createAccessor().setType(from.getType()).setArray(values).setBuffer(from.getBuffer()));
    }
    primitive.setIndices(document.createAccessor().setType('SCALAR').setArray(new Uint16Array(kept.map((_, i) => i))).setBuffer(index.getBuffer()));
    scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
  }
}

const buildVillage = () => buildPlainKit('Village', VILLAGE);
const buildRuins = () => buildPlainKit('Ruins', [...RUINS, ...RUINS_DETAILS], addIronParts);
const buildPlainRuins = () => buildPlainKit('Ruins', RUINS);

/** A kit whose texture is already part of another one. */
async function buildPlainKit(title, names, extend) {
  const document = await io.readBinary(await buildKit(title, names, extend));
  for (const texture of document.getRoot().listTextures()) texture.dispose();
  await document.transform(dedup(), prune({ keepLeaves: true, keepAttributes: true }), unpartition());
  return io.writeBinary(document);
}

// The houses are simple already, and lose their white walls when they get simpler.
const buildLightVillage = () => buildLightKit(buildVillage, /home/, 0.33);
const buildLightRuins = () => buildLightKit(buildPlainRuins, /^$/, 0.2);

async function buildLightKit(build, keep, share) {
  await MeshoptSimplifier.ready;
  const document = await io.readBinary(await build());
  const meshes = document.getRoot().listMeshes();
  const primitives = meshes.flatMap((mesh) => mesh.listPrimitives());
  const houses = new Set(meshes.filter((mesh) => keep.test(mesh.getName())).flatMap((mesh) => mesh.listPrimitives()));
  // Every hard edge splits the surface. Without the normals, parts can be joined and simplified as a whole.
  for (const primitive of primitives) primitive.setAttribute('NORMAL', null);
  await document.transform(weld());
  for (const primitive of primitives) {
    const indices = primitive.getIndices();
    const positions = primitive.getAttribute('POSITION').getArray();
    // The texture is a palette, so keeping its coordinates keeps the colors.
    const colors = primitive.getAttribute('TEXCOORD_0').getArray();
    const [fewer] = MeshoptSimplifier.simplifyWithAttributes(
      new Uint32Array(indices.getArray()), positions, 3, colors, 2, [4, 4], null, Math.ceil((indices.getCount() / 3) * (houses.has(primitive) ? 0.5 : share)) * 3, 0.06, houses.has(primitive) ? ['Prune'] : ['Permissive', 'Prune'],
    );
    indices.setArray(new Uint16Array(fewer));
  }
  // Flat faces look like the originals again.
  await document.transform(normals({ overwrite: true }), weld(), dedup(), prune({ keepLeaves: true, keepAttributes: true }), unpartition());
  return io.writeBinary(document);
}

/** The same plants and rocks with far fewer triangles, for the distance. */
async function buildLightForest() {
  await MeshoptSimplifier.ready;
  const document = await io.readBinary(await buildForest());
  for (const node of document.getRoot().listNodes()) if (/^Grass/.test(node.getName())) node.dispose();
  // The texture is taken from the full kit.
  for (const texture of document.getRoot().listTextures()) texture.dispose();
  // Without its texture the kit would lose its texture coordinates in finish().
  await document.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.15, error: 0.12 }), dedup(), prune({ keepLeaves: true, keepAttributes: true }), unpartition());
  return io.writeBinary(document);
}

async function finish(document, ...transforms) {
  await document.transform(...transforms, dedup(), prune({ keepLeaves: true }), unpartition());
  for (const texture of document.getRoot().listTextures()) if (HALVED.includes(texture.getName())) texture.setImage(halvePng(texture.getImage()));
  return io.writeBinary(document);
}

const builds = {
  aeren: ['characters/aeren.glb', buildAeren],
  'aeren-animations': ['animations/aeren.glb', buildAnimations],
  forest: ['environments/forest/forest.glb', buildForest],
  riverside: ['environments/river/riverside.glb', buildRiverside],
  village: ['environments/village/village.glb', buildVillage],
  'village-light': ['environments/village/village-light.glb', buildLightVillage],
  ruins: ['environments/ruins/ruins.glb', buildRuins],
  'ruins-light': ['environments/ruins/ruins-light.glb', buildLightRuins],
  'forest-light': ['environments/forest/forest-light.glb', buildLightForest],
};

await rm(OUTPUT, { recursive: true, force: true });
const models = {};
for (const [name, [file, build]] of Object.entries(builds)) {
  const data = await build();
  await mkdir(path.dirname(path.join(OUTPUT, file)), { recursive: true });
  await writeFile(path.join(OUTPUT, file), data);
  models[name] = { file, bytes: data.byteLength, hash: createHash('sha256').update(data).digest('hex').slice(0, 10) };
  console.log(`${file}  ${(data.byteLength / 1024).toFixed(0)} KB`);
}
await writeFile(path.join(OUTPUT, 'manifest.json'), `${JSON.stringify({ models }, null, 2)}\n`);
