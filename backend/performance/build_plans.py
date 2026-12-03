"""Write separate, loopback-only JMeter plans for FinGenie."""

from pathlib import Path
from xml.etree import ElementTree as ET


def prop(node, key, value, kind="stringProp"):
    ET.SubElement(node, kind, name=key).text = str(value)


def item(tree, tag, title, gui):
    el = ET.SubElement(
        tree, tag, guiclass=gui, testclass=tag, testname=title, enabled="true"
    )
    return el, ET.SubElement(tree, "hashTree")


def assertion(tree, field, expected, match_type):
    node, _ = item(tree, "ResponseAssertion", f"Assert {expected}", "AssertionGui")
    values = ET.SubElement(node, "collectionProp", name="Asserion.test_strings")
    prop(values, "expected", expected)
    prop(node, "Assertion.test_field", field)
    prop(node, "Assertion.test_type", match_type, "intProp")
    prop(node, "Assertion.assume_success", "false", "boolProp")


def plan(filename, title, users):
    root = ET.Element("jmeterTestPlan", version="1.2", properties="5.0", jmeter="5.6.3")
    root_tree = ET.SubElement(root, "hashTree")
    _, test_tree = item(root_tree, "TestPlan", title, "TestPlanGui")
    group, group_tree = item(
        test_tree, "ThreadGroup", "Authenticated virtual users", "ThreadGroupGui"
    )
    prop(group, "ThreadGroup.num_threads", "${__P(users," + str(users) + ")}")
    prop(group, "ThreadGroup.ramp_time", "${__P(ramp,1)}")
    prop(group, "ThreadGroup.on_sample_error", "stoptestnow")
    loop = ET.SubElement(
        group,
        "elementProp",
        name="ThreadGroup.main_controller",
        elementType="LoopController",
        guiclass="LoopControlPanel",
        testclass="LoopController",
        testname="Repeats",
        enabled="true",
    )
    prop(loop, "LoopController.continue_forever", "false", "boolProp")
    prop(loop, "LoopController.loops", 1)
    dataset, _ = item(
        group_tree,
        "CSVDataSet",
        "One synthetic workspace per virtual user",
        "TestBeanGUI",
    )
    for key, value in {
        "filename": "${__P(fixtures,)}",
        "fileEncoding": "UTF-8",
        "variableNames": "token,workspace",
        "delimiter": ",",
        "shareMode": "shareMode.all",
    }.items():
        prop(dataset, key, value)
    for key, value in {
        "ignoreFirstLine": "false",
        "quotedData": "false",
        "recycle": "false",
        "stopThread": "true",
    }.items():
        prop(dataset, key, value, "boolProp")

    headers, _ = item(
        group_tree, "HeaderManager", "Synthetic Authorization", "HeaderPanel"
    )
    entries = ET.SubElement(headers, "collectionProp", name="HeaderManager.headers")
    header = ET.SubElement(entries, "elementProp", name="", elementType="Header")
    prop(header, "Header.name", "Authorization")
    prop(header, "Header.value", "Bearer ${token}")

    repeats, requests = item(
        group_tree,
        "LoopController",
        "Read dashboard and analysis repeatedly",
        "LoopControlPanel",
    )
    prop(repeats, "LoopController.continue_forever", "false", "boolProp")
    prop(repeats, "LoopController.loops", "${__P(loops,12)}")

    timer, _ = item(requests, "ConstantTimer", "Pace each request", "ConstantTimerGui")
    prop(timer, "ConstantTimer.delay", "${__P(think_ms,75)}")

    for route in ("dashboard", "analysis"):
        request, request_tree = item(
            requests, "HTTPSamplerProxy", f"GET {route}", "HttpTestSampleGui"
        )
        for key, value in {
            "domain": "127.0.0.1",
            "port": "${__P(port,8765)}",
            "protocol": "http",
            "path": f"/api/workspaces/${{workspace}}/{route}",
            "method": "GET",
            "connect_timeout": "3000",
            "response_timeout": "5000",
        }.items():
            prop(request, "HTTPSampler." + key, value)
        prop(request, "HTTPSampler.use_keepalive", "true", "boolProp")

        assertion(request_tree, "Assertion.response_code", "200", 8)
        assertion(
            request_tree,
            "Assertion.response_data",
            r'"key"\s*:\s*"net_cash_flow"\s*,\s*"value"\s*:\s*(?:"2500(?:\.0+)?"|2500(?:\.0+)?)\s*[,}]',
            2,
        )
        assertion(request_tree, "Assertion.response_data", "${workspace}", 16)
    ET.indent(root)
    ET.ElementTree(root).write(filename, encoding="UTF-8", xml_declaration=True)


if __name__ == "__main__":
    directory = Path(__file__).resolve().parent
    plan(directory / "normal-load.jmx", "FinGenie local normal load", 1)
    plan(directory / "stress.jmx", "FinGenie isolated stress and recovery", 15)
