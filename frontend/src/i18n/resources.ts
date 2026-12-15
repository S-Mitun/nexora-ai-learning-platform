/**
 * UI strings for the application shell. Full-module translation and native-speaker review
 * happen in 20R; technical terms keep their English form in parentheses where helpful.
 */
export const resources = {
  en: {
    translation: {
      app: { tagline: 'Personal learning workspace', skip: 'Skip to main content' },
      nav: {
        group_overview: 'Overview', group_academic: 'Academic', group_ai: 'AI learning', group_interactive: 'Interactive learning',
        group_analytics: 'Analytics', group_account: 'Account', pathways: 'Pathways',
        home: 'Home', subjects: 'Subjects',
        syllabus: 'My syllabus', files: 'My notes', tutor: 'AI Tutor', articles: 'Articles', group_learn: 'Learn from the syllabus',
        done: 'Done',
        assistant: 'AI Study Assistant', notes: 'Notes', practice: 'Practice', revision: 'Revision',
        labs: 'Labs', progress: 'Progress', settings: 'Settings',
        soon: 'Soon', open_menu: 'Open navigation', close_menu: 'Close navigation', collapse: 'Collapse sidebar',
        expand: 'Expand sidebar',
      },
      top: {
        search: 'Search or jump to…', context: 'Academic context', manage_contexts: 'Manage contexts',
        new_context: 'New context', language: 'Interface language', account: 'Account', sign_out: 'Sign out',
        notifications: 'Notifications', no_notifications: 'No notifications yet.',
      },
      palette: { placeholder: 'Type a page or action…', empty: 'No matches.', pages: 'Pages', contexts: 'Switch context', actions: 'Actions' },
      module: {
        coming: 'Coming soon',
        coming_text: 'This page is not ready yet.',
        back_home: 'Back to Home',
      },
      hubs: {
        labs: 'Try experiments and see ideas move: simulations and visual explainers.',
        pathways: 'What to learn next and in what order, with mind maps of how topics connect.',
      },
      settings: { title: 'Settings', account: 'Account', contexts: 'Academic contexts', preferences: 'Learning preferences' },
      common: { loading: 'Loading…', retry: 'Try again', saved: 'Saved', close: 'Close', show_password: 'Show password', hide_password: 'Hide password' },
    },
  },
  ta: {
    translation: {
      app: { tagline: 'தனிப்பட்ட கற்றல் பணியிடம்', skip: 'முதன்மை உள்ளடக்கத்திற்குச் செல்' },
      nav: {
        group_overview: 'மேலோட்டம்', group_academic: 'கல்வி', group_ai: 'AI கற்றல்', group_interactive: 'ஊடாடும் கற்றல்',
        group_analytics: 'பகுப்பாய்வு', group_account: 'கணக்கு', pathways: 'கற்றல் பாதைகள்',
        home: 'முகப்பு', subjects: 'பாடங்கள்',
        syllabus: 'என் பாடத்திட்டம்', files: 'என் குறிப்புகள்', tutor: 'AI ஆசிரியர்', articles: 'கட்டுரைகள்',
        group_learn: 'பாடத்திட்டத்திலிருந்து கற்க', done: 'முடிந்தது',
        assistant: 'AI கல்வி உதவியாளர்', notes: 'குறிப்புகள்', practice: 'பயிற்சி', revision: 'மீள்பார்வை',
        labs: 'மெய்நிகர் ஆய்வகங்கள்', progress: 'முன்னேற்றம்',
        settings: 'அமைப்புகள்', soon: 'விரைவில்', open_menu: 'வழிசெலுத்தலைத் திற', close_menu: 'வழிசெலுத்தலை மூடு',
        collapse: 'பக்கப்பட்டியைச் சுருக்கு', expand: 'பக்கப்பட்டியை விரி',
      },
      top: {
        search: 'தேடு அல்லது செல்…', context: 'கல்விச் சூழல்', manage_contexts: 'சூழல்களை நிர்வகி',
        new_context: 'புதிய சூழல்', language: 'இடைமுக மொழி', account: 'கணக்கு', sign_out: 'வெளியேறு',
        notifications: 'அறிவிப்புகள்', no_notifications: 'இன்னும் அறிவிப்புகள் இல்லை.',
      },
      palette: { placeholder: 'பக்கம் அல்லது செயலைத் தட்டச்சு செய்க…', empty: 'பொருத்தம் இல்லை.', pages: 'பக்கங்கள்',
        contexts: 'சூழலை மாற்று', actions: 'செயல்கள்' },
      module: {
        coming: 'விரைவில் வரும்',
        coming_text: 'இந்தப் பக்கம் இன்னும் தயாராகவில்லை.',
        back_home: 'முகப்புக்குத் திரும்பு',
      },
      hubs: {
        labs: 'சோதனைகள் செய்து, கருத்துகள் இயங்குவதைப் பார்: உருவகப்படுத்தல்கள், காட்சி விளக்கங்கள்.',
        pathways: 'அடுத்து என்ன, எந்த வரிசையில் கற்பது, தலைப்புகள் எப்படி இணைகின்றன என்ற மன வரைபடங்களுடன்.',
      },
      settings: { title: 'அமைப்புகள்', account: 'கணக்கு', contexts: 'கல்விச் சூழல்கள்', preferences: 'கற்றல் விருப்பங்கள்' },
      common: { loading: 'ஏற்றுகிறது…', retry: 'மீண்டும் முயல்க', saved: 'சேமிக்கப்பட்டது', close: 'மூடு',
        show_password: 'கடவுச்சொல்லைக் காட்டு', hide_password: 'கடவுச்சொல்லை மறை' },
    },
  },
  te: {
    translation: {
      app: { tagline: 'వ్యక్తిగత అభ్యాస కార్యస్థలం', skip: 'ప్రధాన కంటెంట్‌కు వెళ్లండి' },
      nav: {
        group_overview: 'అవలోకనం', group_academic: 'విద్యా విభాగం', group_ai: 'AI అభ్యాసం', group_interactive: 'ఇంటరాక్టివ్ అభ్యాసం',
        group_analytics: 'విశ్లేషణ', group_account: 'ఖాతా', pathways: 'అభ్యాస మార్గాలు',
        home: 'హోమ్', subjects: 'సబ్జెక్టులు',
        syllabus: 'నా పాఠ్యప్రణాళిక', files: 'నా నోట్స్', tutor: 'AI ట్యూటర్', articles: 'వ్యాసాలు',
        group_learn: 'పాఠ్యప్రణాళిక నుండి నేర్చుకోండి', done: 'పూర్తయింది',
        assistant: 'AI అధ్యయన సహాయకుడు', notes: 'నోట్స్', practice: 'ప్రాక్టీస్', revision: 'పునశ్చరణ',
        labs: 'వర్చువల్ ప్రయోగశాలలు', progress: 'పురోగతి',
        settings: 'సెట్టింగ్‌లు', soon: 'త్వరలో', open_menu: 'నావిగేషన్ తెరవండి', close_menu: 'నావిగేషన్ మూసివేయండి',
        collapse: 'సైడ్‌బార్ కుదించండి', expand: 'సైడ్‌బార్ విస్తరించండి',
      },
      top: {
        search: 'వెతకండి లేదా వెళ్లండి…', context: 'విద్యా సందర్భం', manage_contexts: 'సందర్భాలను నిర్వహించండి',
        new_context: 'కొత్త సందర్భం', language: 'ఇంటర్‌ఫేస్ భాష', account: 'ఖాతా', sign_out: 'సైన్ అవుట్',
        notifications: 'నోటిఫికేషన్లు', no_notifications: 'ఇంకా నోటిఫికేషన్లు లేవు.',
      },
      palette: { placeholder: 'పేజీ లేదా చర్యను టైప్ చేయండి…', empty: 'సరిపోలికలు లేవు.', pages: 'పేజీలు',
        contexts: 'సందర్భం మార్చండి', actions: 'చర్యలు' },
      module: {
        coming: 'త్వరలో వస్తుంది',
        coming_text: 'ఈ పేజీ ఇంకా సిద్ధం కాలేదు.',
        back_home: 'హోమ్‌కు తిరిగి వెళ్లండి',
      },
      hubs: {
        labs: 'ప్రయోగాలు చేసి, భావనలు కదలడం చూడండి: సిమ్యులేషన్లు, దృశ్య వివరణలు.',
        pathways: 'తర్వాత ఏమి, ఏ క్రమంలో నేర్చుకోవాలి, అంశాలు ఎలా కలుస్తాయో మైండ్ మ్యాప్‌లతో.',
      },
      settings: { title: 'సెట్టింగ్‌లు', account: 'ఖాతా', contexts: 'విద్యా సందర్భాలు', preferences: 'అభ్యాస ప్రాధాన్యతలు' },
      common: { loading: 'లోడ్ అవుతోంది…', retry: 'మళ్లీ ప్రయత్నించండి', saved: 'సేవ్ చేయబడింది', close: 'మూసివేయండి',
        show_password: 'పాస్‌వర్డ్ చూపించు', hide_password: 'పాస్‌వర్డ్ దాచు' },
    },
  },
} as const;
