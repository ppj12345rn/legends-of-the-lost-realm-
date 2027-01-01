import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';

const root = fileURLToPath(new URL('..', import.meta.url));
const io = new NodeIO();
const { models } = JSON.parse(await readFile(`${root}public/assets/manifest.json`, 'utf8'));
const open = async (name) => (await io.read(`${root}public/assets/${models[name].file}`)).getRoot();
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

test('original KayKit files are unchanged', async () => {
  const folder = `${root}assets-source/`;
  const listed = (await readFile(`${folder}SHA256SUMS`, 'utf8')).trim().split('\n').map((line) => [line.slice(0, 64), line.slice(66)]);
  for (const [expected, file] of listed) assert.equal(sha256(await readFile(folder + file)), expected, file);
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  assert.equal(files.length, listed.length + 1);
});

test('the manifest matches the built files', async () => {
  for (const { file, bytes, hash } of Object.values(models)) {
    const data = await readFile(`${root}public/assets/${file}`);
    assert.equal(data.byteLength, bytes);
    assert.equal(sha256(data).slice(0, 10), hash);
  }
});

test('Aeren is one mesh with two materials on the 23-bone rig', async () => {
  const aeren = await open('aeren');
  assert.equal(aeren.listMeshes().length, 1);
  assert.deepEqual(aeren.listMaterials().map((m) => m.getName()).sort(), ['knight', 'ranger']);
  assert.equal(aeren.listMeshes()[0].listPrimitives().length, 2);
  assert.equal(aeren.listSkins()[0].listJoints().length, 23);
  assert.ok(!aeren.listNodes().some((node) => /Cape|Quiver|Ranger_Head/.test(node.getName())));
});

test('all six Phase 1 clips target bones that Aeren has', async () => {
  const clips = (await open('aeren-animations')).listAnimations();
  assert.deepEqual(
    clips.map((clip) => clip.getName()).sort(),
    ['Idle_A', 'Jump_Idle', 'Jump_Land', 'Jump_Start', 'Running_A', 'Walking_A'],
  );
  const bones = new Set((await open('aeren')).listNodes().map((node) => node.getName()));
  for (const clip of clips) for (const channel of clip.listChannels()) assert.ok(bones.has(channel.getTargetNode().getName()));
});

test('the forest kit shares one material and one texture', async () => {
  const forest = await open('forest');
  assert.equal(forest.listMaterials().length, 1);
  assert.equal(forest.listTextures().length, 1);
  assert.equal(new Set(forest.listNodes().map((node) => node.getName())).size, forest.listNodes().length);
});

test('the Phase 1 download stays under 5 MB', () => {
  assert.ok(Object.values(models).reduce((sum, model) => sum + model.bytes, 0) < 5_000_000);
});
