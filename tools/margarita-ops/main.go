package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type client struct {
	base, token string
	http        *http.Client
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `Margarita Ops (operación interna)
Uso: margarita-ops <status|activate|grace|suspend|provision> [flags]
Configuración: MARGARITA_OPS_URL y MARGARITA_OPS_TOKEN`)
}

func run(args []string) error {
	command := args[0]
	fs := flag.NewFlagSet(command, flag.ContinueOnError)
	base := fs.String("url", os.Getenv("MARGARITA_OPS_URL"), "URL base de la instalación Margarita")
	token := os.Getenv("MARGARITA_OPS_TOKEN")
	slug := fs.String("slug", "", "slug exacto del workspace")
	plan := fs.String("plan", "", "AUTOSERVICIO, NEGOCIO o PRO")
	months := fs.Int("months", 1, "meses a activar")
	amount := fs.Int("amount-mxn", 0, "importe de transferencia confirmado en MXN")
	reference := fs.String("reference", "", "referencia única del pago")
	operator := fs.String("operator", "", "nombre del operador que verificó la transferencia")
	aiReplies := fs.Int("ai-replies", -1, "límite mensual de respuestas IA acordado")
	callMinutes := fs.Int("call-minutes", -1, "bolsa de minutos acordada")
	graceDays := fs.Int("days", 7, "días de gracia")
	name := fs.String("name", "", "nombre del nuevo proyecto Railway")
	workspace := fs.String("railway-workspace", "", "workspace Railway destino")
	repo := fs.String("repo", "", "repositorio git owner/repo")
	branch := fs.String("branch", "main", "rama a desplegar")
	if err := fs.Parse(args[1:]); err != nil {
		return err
	}

	if command == "provision" {
		return provision(*name, *workspace, *repo, *branch)
	}
	if strings.TrimSpace(*slug) == "" {
		return errors.New("indica --slug")
	}
	c := client{base: strings.TrimRight(*base, "/"), token: token, http: &http.Client{Timeout: 15 * time.Second}}
	if c.base == "" || c.token == "" {
		return errors.New("configura MARGARITA_OPS_URL y MARGARITA_OPS_TOKEN")
	}
	path := "/internal/ops/workspaces/" + url.PathEscape(*slug)
	switch command {
	case "status":
		return c.request(http.MethodGet, path, nil)
	case "activate":
		if *amount <= 0 || *reference == "" || *operator == "" {
			return errors.New("activate requiere --amount-mxn, --reference y --operator; confirma el depósito antes")
		}
		if *aiReplies < 0 || *callMinutes < 0 {
			return errors.New("define explícitamente --ai-replies y --call-minutes según el acuerdo firmado")
		}
		if !validPlan(*plan) {
			return errors.New("--plan debe ser AUTOSERVICIO, NEGOCIO o PRO")
		}
		body := map[string]any{"plan": *plan, "amountMxnCents": *amount * 100, "reference": *reference, "recordedBy": *operator, "months": *months, "aiRepliesLimit": *aiReplies, "callMinutesLimit": *callMinutes}
		return c.request(http.MethodPost, path+"/activate", body)
	case "grace":
		if *graceDays < 1 || *graceDays > 30 {
			return errors.New("--days debe estar entre 1 y 30")
		}
		return c.request(http.MethodPost, path+"/status", map[string]any{"status": "GRACE_PERIOD", "graceEndsAt": time.Now().AddDate(0, 0, *graceDays).UTC().Format(time.RFC3339)})
	case "suspend":
		return c.request(http.MethodPost, path+"/status", map[string]any{"status": "SUSPENDED"})
	default:
		usage()
		return fmt.Errorf("comando desconocido: %s", command)
	}
}

func validPlan(plan string) bool { return plan == "AUTOSERVICIO" || plan == "NEGOCIO" || plan == "PRO" }

func (c client) request(method, path string, body any) error {
	var payload io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		payload = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, c.base+path, payload)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("API respondió %s: %s", resp.Status, strings.TrimSpace(string(data)))
	}
	var pretty bytes.Buffer
	if json.Indent(&pretty, data, "", "  ") == nil {
		fmt.Println(pretty.String())
	} else {
		fmt.Println(string(data))
	}
	return nil
}

func provision(name, railwayWorkspace, repo, branch string) error {
	if strings.TrimSpace(name) == "" || strings.TrimSpace(railwayWorkspace) == "" || strings.TrimSpace(repo) == "" {
		return errors.New("provision requiere --name, --railway-workspace y --repo")
	}
	commands := []string{
		fmt.Sprintf("railway init --name %q --workspace %q", name, railwayWorkspace),
		"railway add --database postgres",
		fmt.Sprintf("railway add --repo %q --branch %q --service web", repo, branch),
		"# Configura secretos NUEVOS para esta instalación; no copies .env ni valores de Palencia.",
		"railway domain --service web --port 3000",
		"# Completa Meta, webhook, dominio y checklist antes de activar el plan.",
	}
	fmt.Println("Vista previa; no se creó ningún recurso:\n" + strings.Join(commands, "\n"))
	fmt.Println("Revisa y ejecuta los pasos manualmente en Railway; este comando nunca despliega ni copia secretos.")
	return nil
}
