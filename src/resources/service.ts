
import { createBibleRepository } from '../platform/bible';
import { changeResources, loadResources } from '../platform/resources';
import { fromSources } from '../progress/sources';
import { observe } from '../progress/model';
import { plans } from './plans';
import { recordEvent, readingProof, type Enrollment, type ResourceData } from './model';
export type ReadingFacts = { chapter: string; day: string; at: string }[];
export const planDefinition = (enrollment: Enrollment) => plans.find((plan) => plan.id === enrollment.definition);
export const assignments = (enrollment: Enrollment) => enrollment.days ?? planDefinition(enrollment)?.days ?? [];

export function proofFor(plan: Enrollment, reading: ReadingFacts, day: string) {
  const keys = new Set(reading.filter((event) => event.day >= plan.start && event.day <= day && event.at >= plan.createdAt)
    .map((event) => event.chapter));
  return readingProof(assignments(plan), keys);
}
export function eligiblePlanEvents(data: ResourceData, reading: ReadingFacts, now: Date) {
  const { day } = observe(now);
  const events = { ...data.events };
  let changed = false;
  for (const enrollment of Object.values(data.enrollments)) {
    const definition = planDefinition(enrollment);
    if (!definition?.reward || enrollment.pausedOn || day < enrollment.start) continue;
    const event = recordEvent('plan-completed', definition.id, now);
    if (events[event.id]) continue;
    if (definition.days.length && proofFor(enrollment, reading, day).every(Boolean)) {
      events[event.id] = event;
      changed = true;
    }
  }
  return changed ? { ...data, events } : null;
}
export async function readQualifications(): Promise<ReadingFacts> {
  const repository = await createBibleRepository();
  return fromSources({ chapters: await repository.load(), memory: [] })
    .flatMap((item) => item.kind === 'chapter-read' ? [{ chapter: item.chapter, at: item.at, day: item.day }] : []);
}
export async function settlePlans(now = new Date()) {
  const reading = await readQualifications();
  const result = await changeResources((state) => eligiblePlanEvents(state, reading, now));
  return { ...result, reading };
}


export async function settleActivePlans() {
  const { data } = await loadResources();
  if (Object.values(data.enrollments).some((plan) => !plan.pausedOn && planDefinition(plan)?.reward &&
    !data.events['resource:plan-completed:' + plan.definition])) await settlePlans();
}
