//go:build !windows

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func configureWindowIcon(_ *application.WebviewWindow, _ []byte) func() {
	return func() {}
}
