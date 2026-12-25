// [시제품의 대역] 수행평가지
import { z } from 'zod';
import { FactRefs, MediaRef, PassageRef, Text } from '../common.ts';
import type { AddonSpec } from '../addon.ts';

const so = z.strictObject;
const body = so({
  task: Text, media: MediaRef.optional(), passage: PassageRef.optional(), facts: FactRefs,
  rubric: z.array(so({ level: Text, what: Text })).min(2),
});
export const performance = { body, teacher: ['rubric'], notProse: [], sheets: () => ({ main: 2, teacher: 2 }), format: () => '과제와 채점 기준' } satisfies AddonSpec<z.infer<typeof body>>;
