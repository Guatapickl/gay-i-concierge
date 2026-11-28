"""Stub record step for the wrapper checks: a long output between markers, then a failure with a long message."""
print("RECORD-START-MARKER " + "r" * 5000 + " RECORD-END-OF-STDOUT")
raise RuntimeError("RECORD-ERROR-START " + "e" * 3000 + " RECORD-ERROR-END")
