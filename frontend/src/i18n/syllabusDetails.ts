/** Whole-syllabus strings: credits, hours, objectives, lab experiments, books, web resources, tools, levels, OCR pages. */
export const syllabusDetailsStrings = {
  en: {
    details: {
      title: 'Objectives, labs & resources', subtitle: 'Everything else your syllabus lists for this course.',
      tools: 'Tools', unit_tools: 'Tools used in this unit', unit_tools_placeholder: 'Tools, separated by commas (e.g. Python, Colab)',
      level: 'Level', level_placeholder: 'e.g. AP', level_hint: 'Thinking level (Bloom): R, U, AP, AN, E, C or K1–K6',
      level_remember: 'Remember', level_understand: 'Understand', level_apply: 'Apply', level_analyse: 'Analyse',
      level_evaluate: 'Evaluate', level_create: 'Create',
      course_details: 'Credits, hours, objectives, labs and resources',
      theory_hours: 'Theory hours', lab_hours: 'Lab hours',
      ltpc_hint: 'Lecture – Tutorial – Practical hours per week, and Credits',
      theory_line_one: '{{count}} theory hour', theory_line_other: '{{count}} theory hours',
      lab_line_one: '{{count}} lab hour', lab_line_other: '{{count}} lab hours',
      objectives: 'Course objectives', practicals: 'Lab experiments',
      kind_textbook: 'Textbooks', kind_reference: 'Reference books', kind_web: 'Web resources', kind_tool: 'Lab tools',
      one_per_line: 'Write one item per line.',
      found_extras: '{{labs}} lab experiments · {{books}} books & links',
      credits_short_one: '{{count}} credit', credits_short_other: '{{count}} credits',
      reading_wait: 'Reading your syllabus… pages that are scanned or flattened are read with OCR and can take about 15 seconds each.',
      pages_label: 'How each page was read',
      page_text: 'Page {{page}}: text', page_ocr: 'Page {{page}}: read by OCR — check', page_unreadable: 'Page {{page}}: not readable',
      page_empty: 'Page {{page}}: empty',
    },
  },
  ta: {
    details: {
      title: 'நோக்கங்கள், ஆய்வகம் & வளங்கள்', tools: 'கருவிகள்', objectives: 'பாட நோக்கங்கள்', practicals: 'ஆய்வக சோதனைகள்',
      kind_textbook: 'பாடநூல்கள்', kind_reference: 'குறிப்பு நூல்கள்', kind_web: 'இணைய வளங்கள்', kind_tool: 'ஆய்வகக் கருவிகள்',
      level_remember: 'நினைவுகூர்', level_understand: 'புரிந்துகொள்', level_apply: 'பயன்படுத்து', level_analyse: 'பகுப்பாய்',
      level_evaluate: 'மதிப்பிடு', level_create: 'உருவாக்கு',
    },
  },
  te: {
    details: {
      title: 'లక్ష్యాలు, ల్యాబ్ & వనరులు', tools: 'సాధనాలు', objectives: 'కోర్సు లక్ష్యాలు', practicals: 'ల్యాబ్ ప్రయోగాలు',
      kind_textbook: 'పాఠ్యపుస్తకాలు', kind_reference: 'సూచన పుస్తకాలు', kind_web: 'వెబ్ వనరులు', kind_tool: 'ల్యాబ్ సాధనాలు',
      level_remember: 'గుర్తుంచుకో', level_understand: 'అర్థం చేసుకో', level_apply: 'వర్తింపజేయి', level_analyse: 'విశ్లేషించు',
      level_evaluate: 'మూల్యాంకనం చేయి', level_create: 'సృష్టించు',
    },
  },
} as const;
