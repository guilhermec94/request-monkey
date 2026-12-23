package httpclient

import (
	"fmt"
	"net/http"
	"strings"
)

func validateAuth(auth Auth) error {
	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "", AuthTypeNone, AuthTypeBasic, AuthTypeBearer:
		return nil
	default:
		return fmt.Errorf("unsupported auth type %q", auth.Type)
	}
}

func applyAuth(httpReq *http.Request, auth Auth) {
	if len(httpReq.Header.Values("Authorization")) > 0 {
		return
	}

	authType := strings.ToLower(strings.TrimSpace(auth.Type))
	switch authType {
	case "", AuthTypeNone:
		return
	case AuthTypeBasic:
		httpReq.SetBasicAuth(auth.Username, auth.Password)
	case AuthTypeBearer:
		token := strings.TrimSpace(auth.Token)
		if token == "" {
			return
		}
		httpReq.Header.Set("Authorization", "Bearer "+token)
	}
}
