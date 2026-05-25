"""OpenTelemetry setup for cast — tracing + logs. No-op if OTEL_EXPORTER_OTLP_ENDPOINT is absent."""

import logging
import os

logger = logging.getLogger(__name__)


def setup_otel() -> None:
    """Configure OTLP tracing and log export. Silently skipped if env var absent."""
    endpoint = os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT")
    if not endpoint:
        return

    try:
        from opentelemetry import trace
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import (
            OTLPSpanExporter,
        )
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        resource = Resource.create({"service.name": "cast"})

        # Tracing
        provider = TracerProvider(resource=resource)
        provider.add_span_processor(
            BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint))
        )
        trace.set_tracer_provider(provider)

        # Logs — ship Python logging to the same OTLP endpoint
        _setup_otel_logs(endpoint, resource)

        logger.warning("OTel enabled → %s", endpoint)
    except Exception as e:
        logger.warning("OTel setup failed (continuing without): %s", e)


def _setup_otel_logs(endpoint: str, resource: object) -> None:
    """Attach OTLP log exporter to Python's root logger."""
    try:
        from opentelemetry._logs import set_logger_provider
        from opentelemetry.exporter.otlp.proto.http._log_exporter import (
            OTLPLogExporter,
        )
        from opentelemetry.sdk._logs import LoggerProvider, LoggingHandler
        from opentelemetry.sdk._logs.export import BatchLogRecordProcessor

        log_provider = LoggerProvider(resource=resource)  # type: ignore[arg-type]
        log_provider.add_log_record_processor(
            BatchLogRecordProcessor(OTLPLogExporter(endpoint=endpoint))
        )
        set_logger_provider(log_provider)

        handler = LoggingHandler(
            level=logging.DEBUG, logger_provider=log_provider
        )
        logging.getLogger().addHandler(handler)
    except ImportError:
        logger.warning(
            "OTel log export unavailable — install opentelemetry-exporter-otlp-proto-http"
        )
    except Exception as e:
        logger.warning("OTel log export failed (tracing still active): %s", e)
