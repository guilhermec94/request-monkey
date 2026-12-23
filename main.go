package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func defaultAppOptions(assetsFS embed.FS) application.Options {
	return application.Options{
		Name:        "RequestMonkey",
		Description: "Lightweight, local-first desktop HTTP client",
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assetsFS),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	}
}

func defaultWindowOptions() application.WebviewWindowOptions {
	return application.WebviewWindowOptions{
		Title:            "RequestMonkey",
		Width:            1200,
		Height:           800,
		MinWidth:         900,
		MinHeight:        600,
		BackgroundColour: application.NewRGB(15, 23, 42),
		URL:              "/",
	}
}

func main() {
	app := application.New(defaultAppOptions(assets))
	app.Window.NewWithOptions(defaultWindowOptions())

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
