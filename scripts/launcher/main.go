// Windows console entry point for the portable toolkit.
// From the repository root:
// GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o Lancer-Studio.exe scripts/launcher/main.go
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

func fail(err error) {
	fmt.Fprintf(os.Stderr, "%v\nAppuyez sur Entree pour fermer.\n", err)
	_, _ = fmt.Scanln()
	os.Exit(1)
}

func main() {
	self, err := os.Executable()
	if err != nil {
		fail(err)
	}
	dir := filepath.Dir(self)
	if _, err := os.Stat(filepath.Join(dir, "Lancer-Studio.bat")); err != nil {
		fail(fmt.Errorf("Fichier Lancer-Studio.bat introuvable. Extrayez tout le ZIP et gardez les fichiers ensemble"))
	}
	shell := os.Getenv("ComSpec")
	if shell == "" {
		shell = "cmd.exe"
	}
	// The command name is fixed, not entered by a user. The folder is passed as cwd.
	cmd := exec.Command(shell, "/d", "/c", "Lancer-Studio.bat")
	cmd.Dir = dir
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			os.Exit(exit.ExitCode())
		}
		fail(err)
	}
}
