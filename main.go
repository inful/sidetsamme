// Package main serves the Sidetsamme scorekeeper.
package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"mime"
	"net/http"
)

//go:embed web
var webFS embed.FS

func newServer() http.Handler {
	// .mjs is not registered in every Go version; register it so the
	// module is served as JavaScript and not as an octet stream.
	_ = mime.AddExtensionType(".mjs", "text/javascript")

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = w.Write([]byte("ok"))
	})
	mux.Handle("/", http.FileServer(http.FS(mustSub(webFS, "web"))))
	return mux
}

func mustSub(fsys fs.FS, dir string) fs.FS {
	sub, err := fs.Sub(fsys, dir)
	if err != nil {
		panic(err)
	}
	return sub
}

func main() {
	addr := flag.String("addr", ":8080", "address to listen on (e.g. :8080)")
	flag.Parse()
	log.Printf("listening on %s", *addr)
	if err := http.ListenAndServe(*addr, newServer()); err != nil {
		log.Fatal(err)
	}
}
