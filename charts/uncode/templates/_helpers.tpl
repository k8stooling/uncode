{{- define "uncode.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "uncode.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "uncode.labels" -}}
app.kubernetes.io/name: {{ include "uncode.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "uncode.selectorLabels" -}}
app.kubernetes.io/name: {{ include "uncode.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{/* Wisp pods get their own name label: the main Service/Deployment select on name+instance only,
     and a Deployment selector is immutable, so wisp must not match them. */}}
{{- define "uncode.wisp.selectorLabels" -}}
app.kubernetes.io/name: {{ include "uncode.name" . }}-wisp
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
