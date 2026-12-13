import { receptionistQuestions, receptionistTopics } from '@/lib/receptionist-onboarding';

export const prospectSetupIndexes = [0, 1, 3] as const;

export const prospectSetupQuestions = prospectSetupIndexes.map((index) => receptionistQuestions[index]);

export function describeProspectSetup(answers: string[]) {
  return prospectSetupIndexes.map((index, position) => ({
    topic: receptionistTopics[index][1],
    answer: answers[position],
  }));
}
