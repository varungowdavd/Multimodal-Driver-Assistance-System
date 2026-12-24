"""Bounded, explicit multilingual vehicle command vocabulary.

The table is independent from the existing English embedding artifact.
Only complete phrases are matched. Native-script and Romanized forms
are supported; this is not unrestricted translation or vehicle actuation.
"""
import re
import unicodedata
from typing import Literal

LanguageMode = Literal["auto", "en", "kn", "hi"]
LANGUAGES = {"en": "English", "kn": "ಕನ್ನಡ", "hi": "हिन्दी"}
LANGUAGE_MODES = ("auto", *LANGUAGES)
# First phrase for each language is the recommended command in the UI.
COMMANDS = {
    "lights_on": {
        "en": ["Turn on headlights", "Light on", "Lights on"],
        "kn": ["ಲೈಟ್ ಆನ್ ಮಾಡಿ", "ಹೆಡ್‌ಲೈಟ್ ಆನ್ ಮಾಡಿ", "ಲೈಟ್ಸ್ ಆನ್ ಮಾಡಿ", "ದೀಪಗಳನ್ನು ಹಚ್ಚಿ", "light on maadi", "light on madi", "headlight on madi"],
        "hi": ["लाइट चालू करो", "हेडलाइट चालू करो", "लाइट ऑन करो", "लाइट चालू कीजिए", "light on karo", "light chalu karo", "headlight on karo"],
    },
    "lights_off": {
        "en": ["Turn off headlights", "Light off", "Lights off"],
        "kn": ["ಲೈಟ್ ಆಫ್ ಮಾಡಿ", "ಹೆಡ್‌ಲೈಟ್ ಆಫ್ ಮಾಡಿ", "ಲೈಟ್ಸ್ ಆಫ್ ಮಾಡಿ", "ದೀಪಗಳನ್ನು ಆರಿಸಿ", "light off maadi", "light off madi", "headlight off madi"],
        "hi": ["लाइट बंद करो", "हेडलाइट बंद करो", "लाइट ऑफ करो", "लाइट बंद कीजिए", "light off karo", "light band karo", "headlight off karo"],
    },
    "left_door_open": {
        "en": ["Open left door", "Left door open"],
        "kn": ["ಎಡ ಬಾಗಿಲು ತೆರೆಯಿರಿ", "ಎಡ ಬಾಗಿಲನ್ನು ತೆರೆಯಿರಿ", "ಎಡ ಬಾಗಿಲು ತೆರೆ", "ಎಡ ಬಾಗಿಲು ತೆಗೆಯಿರಿ", "ಲೆಫ್ಟ್ ಡೋರ್ ಓಪನ್ ಮಾಡಿ", "left door open madi", "left door open maadi", "eda bagilu tereyiri", "eda bagilu tere", "eda bagilu tegi"],
        "hi": ["बायाँ दरवाज़ा खोलो", "बायां दरवाजा खोलो", "बायाँ दरवाजा खोलो", "बाएं दरवाजे को खोलो", "बायां दरवाज़ा खोलो", "लेफ्ट डोर खोलो", "लेफ्ट डोर ओपन करो", "left door open karo", "left door kholo", "baya darwaza kholo"],
    },
    "left_door_close": {
        "en": ["Close left door", "Left door close"],
        "kn": ["ಎಡ ಬಾಗಿಲು ಮುಚ್ಚಿ", "ಎಡ ಬಾಗಿಲನ್ನು ಮುಚ್ಚಿ", "ಎಡ ಬಾಗಿಲು ಮುಚ್ಚು", "ಲೆಫ್ಟ್ ಡೋರ್ ಕ್ಲೋಸ್ ಮಾಡಿ", "left door close madi", "left door close maadi", "eda bagilu muchchi", "eda bagilu mucchi", "eda bagilu muchi"],
        "hi": ["बायाँ दरवाज़ा बंद करो", "बायां दरवाजा बंद करो", "बायाँ दरवाजा बंद करो", "बाएं दरवाजे को बंद करो", "लेफ्ट डोर बंद करो", "लेफ्ट डोर क्लोज करो", "left door close karo", "left door band karo", "baya darwaza band karo"],
    },
    "right_door_open": {
        "en": ["Open right door", "Right door open"],
        "kn": ["ಬಲ ಬಾಗಿಲು ತೆರೆಯಿರಿ", "ಬಲ ಬಾಗಿಲನ್ನು ತೆರೆಯಿರಿ", "ಬಲ ಬಾಗಿಲು ತೆರೆ", "ಬಲ ಬಾಗಿಲು ತೆಗೆಯಿರಿ", "ರೈಟ್ ಡೋರ್ ಓಪನ್ ಮಾಡಿ", "right door open madi", "right door open maadi", "bala bagilu tereyiri", "bala bagilu tere", "bala bagilu tegi"],
        "hi": ["दायाँ दरवाज़ा खोलो", "दायां दरवाजा खोलो", "दायाँ दरवाजा खोलो", "दाएं दरवाजे को खोलो", "राइट डोर खोलो", "राइट डोर ओपन करो", "right door open karo", "right door kholo", "daya darwaza kholo"],
    },
    "right_door_close": {
        "en": ["Close right door", "Right door close"],
        "kn": ["ಬಲ ಬಾಗಿಲು ಮುಚ್ಚಿ", "ಬಲ ಬಾಗಿಲನ್ನು ಮುಚ್ಚಿ", "ಬಲ ಬಾಗಿಲು ಮುಚ್ಚು", "ರೈಟ್ ಡೋರ್ ಕ್ಲೋಸ್ ಮಾಡಿ", "right door close madi", "right door close maadi", "bala bagilu muchchi", "bala bagilu mucchi", "bala bagilu muchi"],
        "hi": ["दायाँ दरवाज़ा बंद करो", "दायां दरवाजा बंद करो", "दायाँ दरवाजा बंद करो", "दाएं दरवाजे को बंद करो", "राइट डोर बंद करो", "राइट डोर क्लोज करो", "right door close karo", "right door band karo", "daya darwaza band karo"],
    },
    "all_doors_open": {
        "en": ["Open both doors", "Open all doors"],
        "kn": ["ಎರಡೂ ಬಾಗಿಲುಗಳನ್ನು ತೆರೆಯಿರಿ", "ಎರಡೂ ಬಾಗಿಲು ತೆರೆಯಿರಿ", "ಎಲ್ಲಾ ಬಾಗಿಲುಗಳನ್ನು ತೆರೆಯಿರಿ", "ಎರಡೂ ಡೋರ್ ಓಪನ್ ಮಾಡಿ", "both doors open madi", "both doors open maadi", "eradu bagilu tereyiri"],
        "hi": ["दोनों दरवाज़े खोलो", "दोनों दरवाजे खोलो", "सारे दरवाजे खोलो", "दोनों डोर खोलो", "both doors open karo", "dono darwaze kholo"],
    },
    "all_doors_close": {
        "en": ["Close both doors", "Close all doors"],
        "kn": ["ಎರಡೂ ಬಾಗಿಲುಗಳನ್ನು ಮುಚ್ಚಿ", "ಎರಡೂ ಬಾಗಿಲು ಮುಚ್ಚಿ", "ಎಲ್ಲಾ ಬಾಗಿಲುಗಳನ್ನು ಮುಚ್ಚಿ", "ಎರಡೂ ಡೋರ್ ಕ್ಲೋಸ್ ಮಾಡಿ", "both doors close madi", "both doors close maadi", "eradu bagilu muchchi"],
        "hi": ["दोनों दरवाज़े बंद करो", "दोनों दरवाजे बंद करो", "सारे दरवाजे बंद करो", "दोनों डोर बंद करो", "both doors close karo", "dono darwaze band karo"],
    },
    "air_conditioning_on": {
        "en": ["Turn on AC", "Turn on the AC", "AC on", "Switch on AC", "Turn on air conditioning"],
        "kn": ["ಎಸಿ ಆನ್ ಮಾಡಿ", "ಏಸಿ ಆನ್ ಮಾಡಿ", "ಎ ಸಿ ಆನ್ ಮಾಡಿ", "AC ಆನ್ ಮಾಡಿ", "ಎಸಿ ಆನ್ ಮಾಡು", "ac on madi", "ac on maadi"],
        "hi": ["एसी चालू करो", "ए सी चालू करो", "एसी ऑन करो", "AC चालू करो", "एसी चालू कीजिए", "ac chalu karo", "ac on karo"],
    },
    "air_conditioning_off": {
        "en": ["Turn off AC", "Turn off the AC", "AC off", "Switch off AC", "Turn off air conditioning"],
        "kn": ["ಎಸಿ ಆಫ್ ಮಾಡಿ", "ಏಸಿ ಆಫ್ ಮಾಡಿ", "ಎ ಸಿ ಆಫ್ ಮಾಡಿ", "AC ಆಫ್ ಮಾಡಿ", "ಎಸಿ ಆಫ್ ಮಾಡು", "ac off madi", "ac off maadi"],
        "hi": ["एसी बंद करो", "ए सी बंद करो", "एसी ऑफ करो", "AC बंद करो", "एसी बंद कीजिए", "ac band karo", "ac off karo"],
    },
    "play_music": {
        "en": ["Play music", "Start music", "Resume music"],
        "kn": ["ಹಾಡು ಹಾಕಿ", "ಮ್ಯೂಸಿಕ್ ಪ್ಲೇ ಮಾಡಿ", "ಸಂಗೀತ ಹಾಕಿ", "ಹಾಡು ಹಾಕು", "music play madi", "music play maadi", "haadu haaki", "hadu haki"],
        "hi": ["गाना चलाओ", "संगीत चलाओ", "म्यूजिक प्ले करो", "गाना बजाओ", "gana chalao", "gaana bajao", "music play karo"],
    },
    "pause_music": {
        "en": ["Pause music", "Stop music", "Pause the music"],
        "kn": ["ಹಾಡು ನಿಲ್ಲಿಸಿ", "ಮ್ಯೂಸಿಕ್ ಪಾಸ್ ಮಾಡಿ", "ಮ್ಯೂಸಿಕ್ ಪೋಸ್ ಮಾಡಿ", "ಮ್ಯೂಸಿಕ್ ನಿಲ್ಲಿಸಿ", "ಸಂಗೀತ ನಿಲ್ಲಿಸಿ", "music pause madi", "music pause maadi", "haadu nillisi", "hadu nillisi"],
        "hi": ["गाना रोक दो", "गाना बंद करो", "म्यूजिक पॉज़ करो", "म्यूजिक पॉज करो", "संगीत रोक दो", "gana band karo", "gana roko", "music pause karo"],
    },
    "volume_up": {
        "en": ["Increase the volume", "Increase volume", "Volume up"],
        "kn": ["ವಾಲ್ಯೂಮ್ ಹೆಚ್ಚಿಸಿ", "ವಾಲ್ಯೂಮ್ ಜಾಸ್ತಿ ಮಾಡಿ", "ವಾಲ್ಯೂಮ್ ಅಪ್ ಮಾಡಿ", "ಶಬ್ದ ಜಾಸ್ತಿ ಮಾಡಿ", "volume up madi", "volume up maadi", "volume jaasti madi", "volume jasthi maadi"],
        "hi": ["आवाज़ बढ़ाओ", "आवाज बढ़ाओ", "वॉल्यूम बढ़ाओ", "वॉल्यूम अप करो", "volume badhao", "volume up karo", "awaz badhao"],
    },
    "volume_down": {
        "en": ["Decrease the volume", "Decrease volume", "Volume down"],
        "kn": ["ವಾಲ್ಯೂಮ್ ಕಡಿಮೆ ಮಾಡಿ", "ವಾಲ್ಯೂಮ್ ಇಳಿಸಿ", "ವಾಲ್ಯೂಮ್ ಡೌನ್ ಮಾಡಿ", "ಶಬ್ದ ಕಡಿಮೆ ಮಾಡಿ", "volume down madi", "volume down maadi", "volume kadime madi", "volume kadime maadi"],
        "hi": ["आवाज़ कम करो", "आवाज कम करो", "वॉल्यूम कम करो", "वॉल्यूम डाउन करो", "volume kam karo", "volume down karo", "awaz kam karo"],
    },
}


def normalize(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    text = text.replace("\u200c", "").replace("\u200d", "")
    text = " ".join(text.strip().split()).strip(" .!?।॥")
    # Do not remove interior punctuation or unknown words.
    text = re.sub(r"^(?:please|ದಯವಿಟ್ಟು|कृपया) ", "", text, count=1)
    text = re.sub(r" (?:please|ದಯವಿಟ್ಟು|कृपया)$", "", text, count=1)
    return text


# Expand only explicit, complete imperative endings for common spoken variants.
# Never remove arbitrary words, guess the door side, or match a substring.
for intent, variants in COMMANDS.items():
    for language in ("kn", "hi"):
        additions = []
        for phrase in variants[language]:
            if language == "kn":
                endings = ((" madi", " madu"), (" maadi", " maadu"), (" ಮಾಡಿ", " ಮಾಡು"))
            else:
                endings = ((" karo", " kar do"), (" करो", " कर दो"), (" करो", " कीजिए"), (" खोलो", " खोल दो"))
            for old, new in endings:
                if phrase.endswith(old):
                    additions.append(phrase[:-len(old)] + new)
        variants[language].extend(x for x in dict.fromkeys(additions) if x not in variants[language])

ALIASES = {}
for intent, variants in COMMANDS.items():
    for language, phrases in variants.items():
        for phrase in phrases:
            key = normalize(phrase)
            previous = ALIASES.get(key)
            if previous is not None and previous[0] != intent:
                raise ValueError(f"Ambiguous command alias: {phrase}")
            ALIASES[key] = (intent, language)

LOCAL_LATIN = re.compile(
    r"\b(?:madi|maadi|madu|maadu|karo|kar|karna|kijiye|kholo|band|chalu|tere|tereyiri|tegi|muchchi|mucchi|"
    r"bagilu|darwaza|darwaze|haadu|hadu|gana|gaana|kadime|jaasti|jasthi|badhao|beda|bedi|mat|nahi|nahin)\b"
)


def script_hint(text):
    has_kn = any("\u0c80" <= ch <= "\u0cff" for ch in text)
    has_hi = any("\u0900" <= ch <= "\u097f" for ch in text)
    if has_kn and has_hi:
        return "mixed"
    if has_kn:
        return "kn"
    if has_hi:
        return "hi"
    if any(ch.isalpha() and not ch.isascii() for ch in normalize(text)):
        return "other"
    return "latin"


def exact_match(text, mode):
    found = ALIASES.get(normalize(text))
    # English exact shortcuts are usable in every mode; native aliases stay
    # scoped to the selected language. Auto searches all three.
    if found and (mode == "auto" or found[1] in (mode, "en")):
        return found
    return None


def language_response(intent, language, english_response):
    if language == "kn":
        return "ಸಿಮ್ಯುಲೇಷನ್ ಆದೇಶ: " + COMMANDS[intent]["kn"][0] + "."
    if language == "hi":
        return "सिमुलेशन आदेश: " + COMMANDS[intent]["hi"][0] + "।"
    return english_response


def rejection_message(language, reason):
    if language == "kn":
        return "ಆದೇಶ ಗುರುತಿಸಲಾಗಲಿಲ್ಲ. ಒಂದು ಬೆಂಬಲಿತ ಆದೇಶವನ್ನು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ."
    if language == "hi":
        return "आदेश पहचाना नहीं गया। एक समर्थित आदेश दोबारा कहें।"
    return {
        "unsupported_language": "Choose English, Kannada or Hindi and try one command.",
        "uncertain_language": "Language uncertain. Select your language and repeat the command.",
        "language_mismatch": "The text does not match the selected language. Choose Auto or the correct language.",
        "unsupported_local_command": "Use one listed command, or select English for English phrasing.",
    }.get(reason, "Command not recognized. Please use one supported command.")
