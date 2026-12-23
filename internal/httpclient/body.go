package httpclient

import (
	"bytes"
	"fmt"
	"io"
	"mime/multipart"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

func prepareBody(body Body) (io.Reader, string, error) {
	mode := strings.ToLower(strings.TrimSpace(body.Mode))
	switch mode {
	case "", BodyModeNone:
		return nil, "", nil
	case BodyModeRaw:
		contentType, err := rawContentType(body.RawType)
		if err != nil {
			return nil, "", err
		}
		return strings.NewReader(body.Raw), contentType, nil
	case BodyModeFormURLEncoded:
		values := url.Values{}
		for _, field := range body.FormFields {
			if !field.Enabled {
				continue
			}
			key := strings.TrimSpace(field.Key)
			if key == "" {
				continue
			}
			values.Add(key, field.Value)
		}
		return strings.NewReader(values.Encode()), "application/x-www-form-urlencoded", nil
	case BodyModeMultipart:
		return prepareMultipartBody(body.MultipartFields)
	default:
		return nil, "", fmt.Errorf("unsupported body mode %q", body.Mode)
	}
}

func prepareMultipartBody(fields []MultipartField) (io.Reader, string, error) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)

	for _, field := range fields {
		if !field.Enabled {
			continue
		}
		key := strings.TrimSpace(field.Key)
		if key == "" {
			continue
		}

		fieldType := strings.ToLower(strings.TrimSpace(field.Type))
		switch fieldType {
		case "", MultipartFieldTypeText:
			if err := writer.WriteField(key, field.Value); err != nil {
				_ = writer.Close()
				return nil, "", fmt.Errorf("multipart field %q: failed to write text field: %w", key, err)
			}
		case MultipartFieldTypeFile:
			if err := writeMultipartFile(writer, key, field.Value); err != nil {
				_ = writer.Close()
				return nil, "", err
			}
		default:
			_ = writer.Close()
			return nil, "", fmt.Errorf("multipart field %q: unsupported field type %q", key, field.Type)
		}
	}

	if err := writer.Close(); err != nil {
		return nil, "", fmt.Errorf("failed to finalize multipart body: %w", err)
	}

	return bytes.NewReader(buf.Bytes()), writer.FormDataContentType(), nil
}

func writeMultipartFile(writer *multipart.Writer, key, rawPath string) error {
	filePath := strings.TrimSpace(rawPath)
	if filePath == "" {
		return fmt.Errorf("multipart file field %q: no file selected", key)
	}

	f, err := os.Open(filePath)
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to open file %q: %w", key, filePath, err)
	}
	defer func() {
		_ = f.Close()
	}()

	info, err := f.Stat()
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to inspect file %q: %w", key, filePath, err)
	}
	if info.IsDir() {
		return fmt.Errorf("multipart file field %q: %q is a directory, expected a file", key, filePath)
	}

	part, err := writer.CreateFormFile(key, filepath.Base(filePath))
	if err != nil {
		return fmt.Errorf("multipart file field %q: failed to create form file %q: %w", key, filePath, err)
	}

	if _, err := io.Copy(part, f); err != nil {
		return fmt.Errorf("multipart file field %q: failed to read file %q: %w", key, filePath, err)
	}

	return nil
}

func rawContentType(rawType string) (string, error) {
	normalized := strings.ToLower(strings.TrimSpace(rawType))
	switch normalized {
	case "", RawTypeText:
		return "text/plain", nil
	case RawTypeJSON:
		return "application/json", nil
	case RawTypeXML:
		return "application/xml", nil
	default:
		return "", fmt.Errorf("unsupported raw body type %q", rawType)
	}
}
