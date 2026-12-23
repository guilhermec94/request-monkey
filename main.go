package main

import (
	"embed"
	"log"

	"github.com/guilhermec94/request-monkey/internal/httpclient"
	"github.com/guilhermec94/request-monkey/services"
	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func defaultAppOptions(assetsFS embed.FS) application.Options {
	httpClient := httpclient.NewClient(httpclient.DefaultTimeout)
	httpService := services.NewHTTPService(httpClient)
	workspaceService := services.NewWorkspaceService(nil)

	return application.Options{
		Name:        "RequestMonkey",
		Description: "Lightweight, local-first desktop HTTP client",
		Services: []application.Service{
			application.NewService(httpService),
			application.NewService(workspaceService),
		},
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
