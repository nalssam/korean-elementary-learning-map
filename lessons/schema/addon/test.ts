// [시제품의 대역] 평가지의 몸은 평가 담당이 정한다. 여기 것은 겉과 고리를 시험하려고 만든 가장 작은 꼴이다.
import { z } from 'zod';
import { QuizRef, Text } from '../common.ts';
import { QuizItem } from '../lesson.ts';
import type { AddonSpec } from '../addon.ts';

const so = z.strictObject;
const body = so({
  pages: z.number().int().min(1).max(4),
  items: z.array(z.union([so({ quiz: QuizRef }), QuizItem])).min(1),
  key: Text.optional(),
});
export const test = { body, teacher: ['key'], notProse: ['type'], sheets: (b) => ({ main: b.pages, teacher: 1 }), format: (b) => `${b.items.length}문항` } satisfies AddonSpec<z.infer<typeof body>>;
