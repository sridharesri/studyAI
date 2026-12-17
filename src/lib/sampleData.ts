import {
  DocumentChunk,
  Flashcard,
  QuizRecord,
  StudyDocument,
  StudyLog,
  StudyReminder,
  StudyScheduleBlock,
  Subject,
  WorkspaceState,
} from '../types/study';

export function buildSampleStudyDataset(ownerId: string): WorkspaceState {
  const now = new Date();
  const isoNow = now.toISOString();
  const today = isoNow.slice(0, 10);
  const twoWeeksOut = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const biolId = 'sub_biol204';
  const chemId = 'sub_chem312';
  const docBiolId = 'doc_gpcr_07';
  const docChemId = 'doc_sn1_sn2';

  const subjects: Subject[] = [
    {
      id: biolId,
      ownerId,
      code: 'BIOL 204',
      title: 'Cell Signaling',
      color: 'brand',
      mastery: 84,
      examDate: twoWeeksOut,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: chemId,
      ownerId,
      code: 'CHEM 312',
      title: 'Organic Mechanisms',
      color: 'violet',
      mastery: 72,
      examDate: twoWeeksOut,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const documents: StudyDocument[] = [
    {
      id: docBiolId,
      ownerId,
      subjectId: biolId,
      title: 'Lecture 07: GPCR Signaling',
      fileType: 'PDF',
      pageCount: 3,
      wordCount: 280,
      chunkCount: 3,
      summary:
        'G-protein coupled receptors (GPCRs) span the plasma membrane seven times. Ligand binding triggers GDP-to-GTP exchange on the G-alpha subunit, activating adenylyl cyclase to raise intracellular cAMP and stimulate Protein Kinase A (PKA). Cholera toxin locks G-alpha-s in its GTP-bound active state via ADP-ribosylation.',
      summaryProvider: 'Pre-loaded sample excerpt',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: docChemId,
      ownerId,
      subjectId: chemId,
      title: 'SN1 vs SN2 Reaction Pathways',
      fileType: 'DOCX',
      pageCount: 2,
      wordCount: 210,
      chunkCount: 2,
      summary:
        'SN2 reactions proceed in a single concerted step with backside nucleophilic attack, causing complete Walden inversion of stereochemistry and favoring polar aprotic solvents. SN1 reactions form a planar carbocation intermediate first, yielding racemic mixtures and favoring polar protic solvents.',
      summaryProvider: 'Pre-loaded sample excerpt',
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const chunks: DocumentChunk[] = [
    {
      id: 'chk_biol_1',
      ownerId,
      documentId: docBiolId,
      pageNumber: 1,
      chunkIndex: 0,
      text: 'G-protein coupled receptors (GPCRs) are seven-pass transmembrane proteins. Upon extracellular ligand binding, the receptor undergoes a conformational change and acts as a guanine nucleotide exchange factor (GEF), swapping GDP for GTP on the G-alpha subunit.',
      createdAt: isoNow,
    },
    {
      id: 'chk_biol_2',
      ownerId,
      documentId: docBiolId,
      pageNumber: 2,
      chunkIndex: 1,
      text: 'The GTP-bound G-alpha-s subunit dissociates from G-beta-gamma and activates membrane-bound adenylyl cyclase, which converts ATP into cyclic AMP (cAMP). Elevated cAMP binds the regulatory subunits of Protein Kinase A (PKA), releasing active catalytic subunits.',
      createdAt: isoNow,
    },
    {
      id: 'chk_biol_3',
      ownerId,
      documentId: docBiolId,
      pageNumber: 3,
      chunkIndex: 2,
      text: 'Cholera toxin catalyzes ADP-ribosylation of an arginine residue in G-alpha-s, inhibiting its intrinsic GTPase hydrolysis activity. As a result, G-alpha-s stays permanently locked in the active GTP-bound state, causing continuous adenylyl cyclase stimulation and high cAMP.',
      createdAt: isoNow,
    },
    {
      id: 'chk_chem_1',
      ownerId,
      documentId: docChemId,
      pageNumber: 1,
      chunkIndex: 0,
      text: 'In an SN2 reaction, the nucleophile attacks the electrophilic carbon 180 degrees opposite the leaving group in a single concerted bimolecular step. Rate = k[Substrate][Nucleophile]. This results in complete inversion of stereochemical configuration (Walden inversion).',
      createdAt: isoNow,
    },
    {
      id: 'chk_chem_2',
      ownerId,
      documentId: docChemId,
      pageNumber: 2,
      chunkIndex: 1,
      text: 'SN1 reactions are unimolecular (Rate = k[Substrate]) and proceed through a trigonal planar carbocation intermediate. Because the nucleophile can attack either face of the planar carbocation, chiral centers typically produce a ~50:50 racemic mixture.',
      createdAt: isoNow,
    },
  ];

  const flashcards: Flashcard[] = [
    {
      id: 'fc_1',
      ownerId,
      subjectId: biolId,
      documentId: docBiolId,
      front: 'Which enzyme converts ATP into cyclic AMP (cAMP) after G-alpha-s activation?',
      back: 'Adenylyl cyclase (membrane-bound effector enzyme that amplifies the extracellular signal into intracellular cAMP).',
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 1,
      nextReviewAt: new Date(now.getTime() - 3600_000).toISOString(),
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'fc_2',
      ownerId,
      subjectId: biolId,
      documentId: docBiolId,
      front: 'How does cholera toxin keep G-alpha-s permanently active?',
      back: 'It catalyzes ADP-ribosylation of G-alpha-s, blocking intrinsic GTPase hydrolysis so GTP cannot be cleaved back to GDP.',
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 1,
      nextReviewAt: new Date(now.getTime() - 1800_000).toISOString(),
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'fc_3',
      ownerId,
      subjectId: chemId,
      documentId: docChemId,
      front: 'What is the stereochemical outcome of an SN2 reaction on a chiral carbon?',
      back: 'Complete inversion of configuration (Walden inversion) due to 180-degree backside nucleophilic attack.',
      easeFactor: 2.5,
      intervalDays: 2,
      repetitions: 1,
      nextReviewAt: new Date(now.getTime() - 900_000).toISOString(),
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'fc_4',
      ownerId,
      subjectId: chemId,
      documentId: docChemId,
      front: 'Why do SN1 reactions typically yield a racemic mixture?',
      back: 'The rate-determining departure of the leaving group forms a trigonal planar carbocation intermediate accessible from both faces.',
      easeFactor: 2.5,
      intervalDays: 1,
      repetitions: 0,
      nextReviewAt: isoNow,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const quizzes: QuizRecord[] = [
    {
      id: 'quiz_sample_1',
      ownerId,
      subjectId: chemId,
      documentId: docChemId,
      title: 'SN1 vs SN2 Mechanisms Check',
      score: 0,
      totalQuestions: 2,
      status: 'in_progress',
      questions: [
        {
          prompt: 'In an SN2 reaction on a chiral secondary alkyl halide, what is the stereochemical outcome?',
          options: [
            'Complete retention of configuration',
            'Complete inversion of configuration (Walden inversion)',
            '50:50 racemic mixture',
            'Elimination to an alkene only',
          ],
          correctIndex: 1,
          explanation: 'Nucleophile attacks 180 degrees opposite the leaving group in a single concerted step.',
          pageNumber: 1,
        },
        {
          prompt: 'Which rate law describes an SN1 solvolysis reaction?',
          options: [
            'Rate = k[Substrate][Nucleophile]',
            'Rate = k[Nucleophile]^2',
            'Rate = k[Substrate]',
            'Rate = k[Base][Substrate]',
          ],
          correctIndex: 2,
          explanation: 'The slow step of SN1 is unimolecular carbocation formation, independent of nucleophile concentration.',
          pageNumber: 2,
        },
      ],
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const schedules: StudyScheduleBlock[] = [
    {
      id: 'sch_1',
      ownerId,
      subjectId: biolId,
      title: 'BIOL 204 Flashcards',
      taskType: 'flashcards',
      timeSlot: '09:00 AM',
      durationMinutes: 20,
      completed: true,
      scheduledDate: today,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'sch_2',
      ownerId,
      subjectId: chemId,
      title: 'CHEM 312 Practice Quiz',
      taskType: 'quiz',
      timeSlot: '02:30 PM',
      durationMinutes: 25,
      completed: false,
      scheduledDate: today,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'sch_3',
      ownerId,
      subjectId: biolId,
      title: 'GPCR Summary Review',
      taskType: 'summary',
      timeSlot: '07:00 PM',
      durationMinutes: 15,
      completed: false,
      scheduledDate: today,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const reminders: StudyReminder[] = [
    {
      id: 'rem_1',
      ownerId,
      title: 'Review due BIOL 204 & CHEM 312 flashcards',
      remindAt: '18:00',
      enabled: true,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
    {
      id: 'rem_2',
      ownerId,
      title: 'Take Organic Mechanisms practice quiz',
      remindAt: '20:00',
      enabled: true,
      createdAt: isoNow,
      updatedAt: isoNow,
    },
  ];

  const studyLogs: StudyLog[] = [4, 3, 2, 1, 0].map((daysAgo, i) => {
    const d = new Date(now.getTime() - daysAgo * 86400_000).toISOString().slice(0, 10);
    return {
      id: `log_seed_${i}`,
      ownerId,
      subjectId: i % 2 === 0 ? biolId : chemId,
      activityType: i % 2 === 0 ? 'flashcard' : 'quiz',
      minutes: 20 + i * 5,
      accuracy: 78 + i * 3,
      xpEarned: 35,
      loggedDate: d,
      createdAt: isoNow,
    };
  });

  return {
    subjects,
    documents,
    chunks,
    flashcards,
    flashcardReviews: [],
    quizzes,
    quizAttempts: [],
    ragConversations: [],
    ragMessages: [],
    schedules,
    reminders,
    studyLogs,
  };
}
