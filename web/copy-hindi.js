// The plain-language summary in Hindi (#60), for the child's answer and its reason.
// Same meaning as copy.actions and copy.reasons, never stronger. Gender-neutral, since the app
// doesn't know a child's gender. Needs a native speaker's review before it is relied on.
export const hindi = {
  heading: 'हिंदी में',
  label: 'हिंदी में सार',
  actions: {
    GO_FOR_CLASS: 'स्कूल जाना है',
    GO_FOR_TEST: 'टेस्ट के लिए स्कूल जाना है',
    HYBRID: 'हाइब्रिड दिन',
    CHECK_TIMETABLE: 'टाइमटेबल देखें',
    CHECK_SCHOOL: 'स्कूल से पूछें',
    fallback: 'नीचे विवरण देखें',
  },
  reasons: {
    ON_SITE_LESSONS_AND_MOVED_TEST: 'पढ़ाई स्कूल में है। बदला हुआ टेस्ट इसी दिन है। देख लें कि इसमें {name} की कक्षा शामिल है।',
    MOVED_TEST_TODAY: 'बदला हुआ टेस्ट इसी दिन है। समय और जगह के लिए टाइमटेबल देखें।',
    ON_SITE_LESSONS: 'इस कक्षा की पढ़ाई फिर से स्कूल में हो रही है।',
    ONLINE_WHERE_AVAILABLE: 'पढ़ाई हाइब्रिड मोड में है।',
    TEST_REQUIRES_CAMPUS: 'टेस्ट स्कूल आकर ही देना होगा।',
    TEST_MEMBERSHIP_UNKNOWN: 'नोटिस में साफ़ नहीं लिखा कि यह टेस्ट {name} के लिए है या नहीं।',
    LESSON_MEMBERSHIP_UNKNOWN: 'आपकी दी गई जानकारी से पता नहीं चलता कि उस दिन {name} की कक्षा है या नहीं।',
    CONFLICTING_INSTRUCTIONS: 'इस दिन के लिए नोटिसों में अलग-अलग निर्देश हैं।',
    NO_CONFIRMED_PLAN: 'नोटिसों से उस दिन {name} के लिए कोई पक्की योजना तय नहीं होती।',
    fallback: 'नीचे विवरण देखें।',
  },
  counts: 'स्कूल के फ़ैसलों के लिए स्कूल का नोटिस ही मान्य है।',
};
