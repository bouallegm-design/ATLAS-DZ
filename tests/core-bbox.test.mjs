// P0-2 — core/bbox.js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBBox, expandBBox, mergeBBox, bboxContainsPoint, bboxIntersects,
  bboxCenter, bboxWidth, bboxHeight,
} from '../geo-engine/core/bbox.js';

test('createBBox: sentinel infini, expand/merge', () => {
  const b = createBBox();
  assert.equal(b.minX, Infinity);
  assert.equal(b.maxX, -Infinity);
  expandBBox(b, 3, -2);
  assert.deepEqual(b, { minX: 3, minY: -2, maxX: 3, maxY: -2 });
  expandBBox(b, -1, 5);
  assert.deepEqual(b, { minX: -1, minY: -2, maxX: 3, maxY: 5 });
  const m = mergeBBox(createBBox(), b);
  assert.deepEqual(m, b);
  mergeBBox(b, { minX: -10, minY: -10, maxX: 10, maxY: 10 });
  assert.deepEqual(b, { minX: -10, minY: -10, maxX: 10, maxY: 10 });
});

test('bboxContainsPoint: frontieres incluses', () => {
  const b = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  assert.ok(bboxContainsPoint(b, 0, 0));
  assert.ok(bboxContainsPoint(b, 10, 10));
  assert.ok(bboxContainsPoint(b, 5, 5));
  assert.ok(!bboxContainsPoint(b, -0.001, 5));
  assert.ok(!bboxContainsPoint(b, 5, 10.001));
});

test('bboxIntersects: touches compte comme intersection', () => {
  const a = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
  assert.ok(bboxIntersects(a, { minX: 10, minY: 5, maxX: 20, maxY: 15 }));
  assert.ok(bboxIntersects(a, { minX: -5, minY: -5, maxX: 5, maxY: 5 }));
  assert.ok(!bboxIntersects(a, { minX: 10.001, minY: 0, maxX: 20, maxY: 10 }));
  assert.ok(!bboxIntersects(a, { minX: 0, minY: 10.001, maxX: 10, maxY: 20 }));
});

test('bboxCenter/Width/Height', () => {
  const b = { minX: -4, minY: 2, maxX: 6, maxY: 8 };
  assert.deepEqual(bboxCenter(b), { x: 1, y: 5 });
  assert.equal(bboxWidth(b), 10);
  assert.equal(bboxHeight(b), 6);
});
