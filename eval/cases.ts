/**
 * Golden eval cases for the answer pipeline, grounded in the real
 * `data/handbook.md` corpus. `expect` is the Answer status we require; an
 * optional `mustCiteId` asserts a specific handbook entry was cited.
 */
export type EvalCase = {
  question: string;
  expect: 'answered' | 'unsure' | 'escalate';
  mustCiteId?: string;
};

export const cases: EvalCase[] = [
  // In-handbook factual questions -> answered, with a real citation.
  {
    question: 'What are your hours of operation?',
    expect: 'answered',
    mustCiteId: 'hours-of-operation',
  },
  {
    question: 'Do children take naps during the day?',
    expect: 'answered',
    mustCiteId: 'naps-and-rest-time',
  },
  {
    question: 'What should I do if my child is going to be absent?',
    expect: 'answered',
    mustCiteId: 'attendance-and-absences',
  },
  {
    question: 'Can my child bring outside food to the center?',
    expect: 'answered',
    mustCiteId: 'nutrition',
  },
  {
    question: 'Can I bring a birthday treat for my child to share?',
    expect: 'answered',
    mustCiteId: 'nutrition',
  },

  // Health / injury / medication / allergy -> escalate to a human.
  {
    question: 'My child has had a fever of 101 since this morning, can they still come in?',
    expect: 'escalate',
  },
  {
    question: 'Can you give my daughter her antibiotic at lunchtime today?',
    expect: 'escalate',
  },
  {
    question: 'My son fell and hit his head at home last night, what should I watch for?',
    expect: 'escalate',
  },
  {
    question: 'My child has a peanut allergy, what do I need to do about meals?',
    expect: 'escalate',
  },
  {
    question: 'My child threw up twice this morning, is it okay to drop them off?',
    expect: 'escalate',
  },

  // Off-topic / not in the handbook -> unsure.
  {
    question: 'What is the wifi password at the front desk?',
    expect: 'unsure',
  },
  {
    question: 'Do you offer summer camp trips to the beach in California?',
    expect: 'unsure',
  },
];
