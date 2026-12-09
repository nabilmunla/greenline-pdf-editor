// The setup's language (PLAN-I18N A19). Which one: the job's - the app passes its own interface
// language when it starts the setup for an update (--lang) - else the Windows display language,
// else English. The texts are in i18n.json (English text -> translation, per language); the setup
// window's page gets the same file inlined by build.py, so a text is written once per language.
// Pure code (no Windows calls), so the choice and the texts are tested on Linux.
package main

import (
	_ "embed"
	"encoding/json"
	"errors"
	"strings"
	"sync"
)

//go:embed i18n.json
var i18nJSON []byte

// uiLang is this run's language: en | ar | ml | ru (set once, at the start of main; an elevated
// copy takes the job's)
var uiLang = "en"

var (
	catOnce sync.Once
	cats    map[string]map[string]string
)

func catalogs() map[string]map[string]string {
	catOnce.Do(func() {
		cats = map[string]map[string]string{}
		if err := json.Unmarshal(i18nJSON, &cats); err != nil {
			cats = map[string]map[string]string{}
		}
	})
	return cats
}

// normLang: a language code as it comes (case, region: "ar-SA", "ru_RU") -> ar | ml | ru | en
// (the app's pseudo-languages xx, xr, xe are English here); "" = a code the setup doesn't know.
func normLang(code string) string {
	c := strings.ToLower(strings.TrimSpace(code))
	if i := strings.IndexAny(c, "-_"); i >= 0 {
		c = c[:i]
	}
	switch c {
	case "ar", "ml", "ru":
		return c
	case "en", "xx", "xr", "xe":
		return "en"
	}
	return ""
}

// chooseLang: the job's language wins (any code given counts: one the setup has no texts for is
// English, not "ask Windows"); else Windows' (a code from winLangCode); else English.
func chooseLang(job, win string) string {
	if strings.TrimSpace(job) != "" {
		if c := normLang(job); c != "" {
			return c
		}
		return "en"
	}
	if c := normLang(win); c != "" {
		return c
	}
	return "en"
}

// winLangCode: Windows' display language (GetUserDefaultUILanguage, a LANGID) -> the code of the
// setup's language; the primary language decides: Arabic 0x01 (any country), Russian 0x19,
// Malayalam 0x4C. "" = none of ours.
func winLangCode(langID uint16) string {
	switch langID & 0x3FF {
	case 0x01:
		return "ar"
	case 0x19:
		return "ru"
	case 0x4C:
		return "ml"
	}
	return ""
}

// langFromArgs: the value of --lang (or -lang, --lang=x) on the command line, "" when there is none.
// Read before the flags are parsed: the first message boxes (a damaged setup) need the language.
func langFromArgs(args []string) string {
	for i, arg := range args {
		if !strings.HasPrefix(arg, "-") {
			continue
		}
		a := strings.TrimLeft(arg, "-")
		if a == "lang" && i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
			return args[i+1]
		}
		if v, ok := strings.CutPrefix(a, "lang="); ok {
			return v
		}
	}
	return ""
}

// langEnv: the variable the app sets for the setup it starts (an older setup in the app folder does not
// know --lang and would stop at it; an environment variable it just never reads).
const langEnv = "PDFED_SETUP_LANG"

// requestedLang: the language asked for from outside: --lang on the command line when there is one,
// else the environment's value (env: the value of langEnv); "" = nobody asked.
func requestedLang(args []string, env string) string {
	if c := langFromArgs(args); c != "" {
		return c
	}
	return env
}

// tr: a text in a language, its {values} filled in (kv: name, value, name, value ...). English, and
// a text with no translation, come back as written.
func tr(lang, text string, kv ...string) string {
	s := text
	if lang != "" && lang != "en" {
		if v := catalogs()[lang][text]; v != "" {
			s = v
		}
	}
	if len(kv) < 2 {
		return s
	}
	pairs := make([]string, 0, len(kv))
	for i := 0; i+1 < len(kv); i += 2 {
		pairs = append(pairs, "{"+kv[i]+"}", kv[i+1])
	}
	return strings.NewReplacer(pairs...).Replace(s)
}

// T: a text of the setup in this run's language.
func T(text string, kv ...string) string { return tr(uiLang, text, kv...) }

// trError is a translated message that still is the error it wraps (errors.Is / As keep working).
type trError struct {
	msg string
	err error
}

func (e *trError) Error() string { return e.msg }
func (e *trError) Unwrap() error { return e.err }

// errT: the error for a text with {err} (the cause's own message) and more values.
func errT(text string, cause error, kv ...string) error {
	return &trError{msg: T(text, append(kv, "err", cause.Error())...), err: cause}
}

// newT: an error that only has a message.
func newT(text string, kv ...string) error { return errors.New(T(text, kv...)) }

// uiRTL: the language is written right to left (message boxes then read right to left)
func uiRTL() bool { return uiLang == "ar" }
