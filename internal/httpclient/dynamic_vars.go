package httpclient

import (
	"crypto/rand"
	"encoding/binary"
	"fmt"
	mathrand "math/rand/v2"
	"strconv"
	"time"
)

const (
	// Built-in dynamic variable names evaluated fresh on each send.
	DynamicVarUUID         = "$uuid"
	DynamicVarTimestamp    = "$timestamp"
	DynamicVarISOTimestamp = "$isoTimestamp"
	DynamicVarRandomInt    = "$randomInt"

	isoTimestampLayout = "2006-01-02T15:04:05.000Z"
	randomIntMax       = 1000
)

// DynamicVarConfig customizes the clock and randomness sources used by
// NewDynamicVariableResolver. Nil fields fall back to production defaults.
type DynamicVarConfig struct {
	Now       func() time.Time
	NewUUID   func() string
	RandomInt func(maxInclusive int) int
}

// NewDynamicVariableResolver returns a VariableResolver for RequestMonkey's built-in
// dynamic variables ($uuid, $timestamp, $isoTimestamp, $randomInt), generating fresh
// values on every resolution.
func NewDynamicVariableResolver(cfg DynamicVarConfig) VariableResolver {
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = time.Now
	}

	uuidFn := cfg.NewUUID
	if uuidFn == nil {
		uuidFn = generateUUIDv4
	}

	randomIntFn := cfg.RandomInt
	if randomIntFn == nil {
		randomIntFn = func(maxInclusive int) int {
			if maxInclusive <= 0 {
				return 0
			}
			return mathrand.IntN(maxInclusive + 1)
		}
	}

	return func(name string) (string, bool) {
		switch name {
		case DynamicVarUUID:
			return uuidFn(), true
		case DynamicVarTimestamp:
			return strconv.FormatInt(nowFn().UTC().Unix(), 10), true
		case DynamicVarISOTimestamp:
			return nowFn().UTC().Format(isoTimestampLayout), true
		case DynamicVarRandomInt:
			return strconv.Itoa(randomIntFn(randomIntMax)), true
		default:
			return "", false
		}
	}
}

// DefaultDynamicVariableResolver returns a VariableResolver using the system clock
// and standard random sources for all built-in dynamic variables.
func DefaultDynamicVariableResolver() VariableResolver {
	return NewDynamicVariableResolver(DynamicVarConfig{})
}

// ChainVariableResolvers combines resolvers in order, returning the first match.
func ChainVariableResolvers(resolvers ...VariableResolver) VariableResolver {
	return func(name string) (string, bool) {
		for _, r := range resolvers {
			if r == nil {
				continue
			}
			if val, ok := r(name); ok {
				return val, true
			}
		}
		return "", false
	}
}

// MapVariableResolver returns a VariableResolver backed by a string map.
func MapVariableResolver(vars map[string]string) VariableResolver {
	return func(name string) (string, bool) {
		if len(vars) == 0 {
			return "", false
		}
		val, ok := vars[name]
		return val, ok
	}
}

func generateUUIDv4() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		// crypto/rand.Read does not fail in Go 1.24+, but keep a panic-free fallback.
		binary.LittleEndian.PutUint64(b[0:8], mathrand.Uint64())
		binary.LittleEndian.PutUint64(b[8:16], mathrand.Uint64())
	}

	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80

	return fmt.Sprintf(
		"%08x-%04x-%04x-%04x-%012x",
		b[0:4],
		b[4:6],
		b[6:8],
		b[8:10],
		b[10:16],
	)
}
