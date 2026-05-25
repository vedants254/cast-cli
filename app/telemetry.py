"""OpenTelemetry setup for cast. No-op if OTEL_EXPORTER_OTLP_ENDPOINT is absent."""

import logging
import os

logger = logging.getLogger(__name__)


def setup_otel() -> None:
    """Configure OTLP tracing. Called once in app lifespan; silently skipped if env var absent."""
    endpoint = os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT")
    if not endpoint:
        return

    try:
        from opentelemetry import trace
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor

        resource = Resource.create({"service.name": "cast"})
        provider = TracerProvider(resource=resource)
        exporter = OTLPSpanExporter(endpoint=endpoint)
        provider.add_span_processor(BatchSpanProcessor(exporter))
        trace.set_tracer_provider(provider)
        logger.info("OTel tracing enabled → %s", endpoint)
    except Exception as e:
        logger.warning("OTel setup failed (continuing without tracing): %s", e)
