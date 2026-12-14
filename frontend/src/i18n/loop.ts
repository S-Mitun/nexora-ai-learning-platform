/** The loop inside Practice: how sure, help, report. */
export const loopStrings = {
  en: { loop: {
    sure: 'How sure are you?', sure_1: 'I guessed', sure_2: 'Fairly sure', sure_3: 'Sure',
    show_page: 'Show the page', show_page_note: 'Counts as help', helped: 'Answered with help',
    report: 'Report this question', reported: 'Reported. It no longer counts.',
    reason_wrong_key: 'The answer is wrong', reason_unclear: 'The question is unclear', reason_not_in_syllabus: 'Not in my syllabus', reason_other: 'Something else',
  } },
  ta: { loop: {
    sure: 'எவ்வளவு உறுதி?', sure_1: 'ஊகித்தேன்', sure_2: 'ஓரளவு உறுதி', sure_3: 'உறுதி',
    show_page: 'பக்கத்தைக் காட்டு', show_page_note: 'இது உதவியாகக் கணக்கிடப்படும்', helped: 'உதவியுடன் பதிலளித்தது',
    report: 'இந்தக் கேள்வியைப் புகாரளி', reported: 'புகாரளிக்கப்பட்டது. இனி கணக்கில் இல்லை.',
    reason_wrong_key: 'விடை தவறு', reason_unclear: 'கேள்வி தெளிவாக இல்லை', reason_not_in_syllabus: 'என் பாடத்திட்டத்தில் இல்லை', reason_other: 'வேறு காரணம்',
  } },
  te: { loop: {
    sure: 'ఎంత ఖచ్చితంగా ఉన్నారు?', sure_1: 'ఊహించాను', sure_2: 'కొంతవరకు ఖచ్చితం', sure_3: 'ఖచ్చితం',
    show_page: 'పేజీ చూపించు', show_page_note: 'ఇది సహాయంగా లెక్కిస్తాం', helped: 'సహాయంతో జవాబు ఇచ్చారు',
    report: 'ఈ ప్రశ్నపై ఫిర్యాదు', reported: 'ఫిర్యాదు చేశారు. ఇక లెక్కలో ఉండదు.',
    reason_wrong_key: 'జవాబు తప్పు', reason_unclear: 'ప్రశ్న స్పష్టంగా లేదు', reason_not_in_syllabus: 'నా పాఠ్యప్రణాళికలో లేదు', reason_other: 'వేరే కారణం',
  } },
} as const;
