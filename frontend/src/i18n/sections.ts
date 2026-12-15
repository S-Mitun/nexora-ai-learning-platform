/** The frame every hub shares: the two sections and what to do when one has nothing to show. */
export const sectionStrings = {
  en: { sections: {
    label: 'Sections', syllabus: 'From your syllabus', notes: 'Doubts from your notes',
    needs_syllabus: 'Upload the syllabus of {{subject}} first', upload_syllabus: 'Upload syllabus',
    needs_files: 'Add teacher notes or your own files to ask doubts here', add_files: 'Add files',
    loading_subjects: 'Loading your subjects', no_subjects: 'Add a subject to begin',
  } },
  ta: { sections: {
    label: 'பிரிவுகள்', syllabus: 'உங்கள் பாடத்திட்டத்திலிருந்து', notes: 'உங்கள் குறிப்புகளிலிருந்து சந்தேகங்கள்',
    needs_syllabus: 'முதலில் {{subject}} பாடத்திட்டத்தைப் பதிவேற்றுங்கள்', upload_syllabus: 'பாடத்திட்டத்தைப் பதிவேற்று',
    needs_files: 'இங்கே சந்தேகம் கேட்க ஆசிரியர் குறிப்புகளை அல்லது உங்கள் கோப்புகளைச் சேர்க்கவும்', add_files: 'கோப்புகளைச் சேர்',
    loading_subjects: 'உங்கள் பாடங்கள் ஏற்றப்படுகின்றன', no_subjects: 'தொடங்க ஒரு பாடத்தைச் சேர்க்கவும்',
  } },
  te: { sections: {
    label: 'విభాగాలు', syllabus: 'మీ పాఠ్యప్రణాళిక నుండి', notes: 'మీ నోట్స్ నుండి సందేహాలు',
    needs_syllabus: 'ముందుగా {{subject}} పాఠ్యప్రణాళికను అప్‌లోడ్ చేయండి', upload_syllabus: 'పాఠ్యప్రణాళిక అప్‌లోడ్ చేయి',
    needs_files: 'ఇక్కడ సందేహాలు అడగడానికి టీచర్ నోట్స్ లేదా మీ సొంత ఫైళ్లను చేర్చండి', add_files: 'ఫైళ్లు చేర్చు',
    loading_subjects: 'మీ సబ్జెక్టులు లోడ్ అవుతున్నాయి', no_subjects: 'మొదలుపెట్టడానికి ఒక సబ్జెక్టును చేర్చండి',
  } },
} as const;
