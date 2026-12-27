// Tests of content.ts: the addresses of the server's content route.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { url, output } = load('common/content').content;

test('url names the kind first and leaves out the params that are not given', () => {
  assert.equal(url('note', { step: 'build' }), 'content?of=note&step=build');
  assert.equal(url('output', { step: 'a', item: undefined, n: null }), 'content?of=output&step=a');
  assert.equal(url('transcript', { n: 3 }), 'content?of=transcript&n=3');
});

test('url escapes the loop path of a step', () => {
  assert.equal(url('output', { step: 'w[2]/run tests&more' }), 'content?of=output&step=w%5B2%5D%2Frun+tests%26more');
});

test('output reads a step, or its item, and an empty item is none', () => {
  assert.equal(output('fan', 0), 'content?of=output&step=fan&item=0');
  assert.equal(output('fan', '3'), 'content?of=output&step=fan&item=3');
  assert.equal(output('fan', ''), 'content?of=output&step=fan');
  assert.equal(output('fan'), 'content?of=output&step=fan');
});
